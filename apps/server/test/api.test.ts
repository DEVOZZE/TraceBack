import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REDACTED } from "@traceback/shared";
import { traceback, TracebackStore } from "@traceback/core";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { ServerConfig } from "../src/config.js";

const TOKEN = "test-token-0123456789abcdef";

let store: TracebackStore;
let config: ServerConfig;
let api: express.Express;
let target: Server;
let targetOrigin: string;

const auth = { authorization: `Bearer ${TOKEN}` };
const get = (path: string) => request(api).get(path).set(auth);
const post = (path: string, body: object) => request(api).post(path).set(auth).send(body);

beforeAll(async () => {
  store = new TracebackStore(":memory:");
  config = loadConfig({ TRACEBACK_TOKEN: TOKEN, TRACEBACK_DASHBOARD_DIR: "./does-not-exist" });
  api = createApp(store, config);

  // An application recording into the same store.
  const app = express();
  app.use(traceback({ store }));
  app.use(express.json());
  app.get("/hello", (_req, res) => res.json({ hello: "world" }));
  app.post("/login", (req, res) => res.json({ token: "abc", user: req.body.user }));
  target = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  targetOrigin = `http://127.0.0.1:${(target.address() as AddressInfo).port}`;

  await request(targetOrigin).get("/hello?lang=en");
  await request(targetOrigin)
    .post("/login")
    .set("cookie", "sid=xyz")
    .send({ user: "ada", password: "pw" });
  for (let i = 0; i < 20 && store.listRecordings().total < 2; i++) {
    await new Promise((r) => setImmediate(r));
  }
});

afterAll(async () => {
  target.closeAllConnections();
  await new Promise((r) => target.close(r));
  store.close();
});

describe("access control", () => {
  it("serves health without a token", async () => {
    await request(api).get("/api/health").expect(200, { status: "ok" });
  });

  it("rejects missing and wrong tokens", async () => {
    const missing = await request(api).get("/api/recordings").expect(401);
    expect(missing.body.error.code).toBe("unauthorized");
    expect(missing.headers["www-authenticate"]).toContain("Bearer");
    await request(api).get("/api/recordings").set("authorization", "Bearer nope").expect(401);
    await request(api).get("/api/recordings").set("authorization", TOKEN).expect(401);
  });

  it("rejects unexpected Host headers (DNS rebinding)", async () => {
    const res = await request(api).get("/api/health").set("host", "evil.example:4319").expect(403);
    expect(res.body.error.code).toBe("host_not_allowed");
    await request(api).get("/api/health").set("host", "localhost:4319").expect(200);
    await request(api).get("/api/health").set("host", "[::1]:4319").expect(200);
  });

  it("sets security headers and disables caching of API responses", async () => {
    const res = await get("/api/recordings").expect(200);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("refuses short configured tokens", () => {
    expect(() => loadConfig({ TRACEBACK_TOKEN: "short" })).toThrow(/at least 16/);
  });
});

describe("recordings API", () => {
  it("lists, filters and validates query parameters", async () => {
    const all = await get("/api/recordings").expect(200);
    expect(all.body.total).toBe(2);
    expect(all.body.items[0].method).toBe("POST");

    const gets = await get("/api/recordings?method=get&status=2xx&search=lang").expect(200);
    expect(gets.body.items.map((r: { path: string }) => r.path)).toEqual(["/hello"]);

    const bad = await get("/api/recordings?method=FETCH&pageSize=1000").expect(400);
    expect(bad.body.error.code).toBe("validation_error");
    expect(bad.body.error.details.map((d: { path: string }) => d.path).sort()).toEqual([
      "method",
      "pageSize",
    ]);
    await get("/api/recordings?status=7xx").expect(400);
  });

  it("returns details with secrets redacted", async () => {
    const list = await get("/api/recordings?method=POST").expect(200);
    const detail = await get(`/api/recordings/${list.body.items[0].id}`).expect(200);
    expect(detail.body.request.headers.cookie).toBe(REDACTED);
    expect(JSON.parse(detail.body.request.body.content)).toEqual({
      user: "ada",
      password: REDACTED,
    });
    expect(JSON.parse(detail.body.response.body.content)).toEqual({ token: REDACTED, user: "ada" });
    await get("/api/recordings/unknown").expect(404);
  });

  it("returns stats", async () => {
    const stats = await get("/api/stats?hours=6").expect(200);
    expect(stats.body).toMatchObject({ totalRecordings: 2, successful: 2, failed: 0 });
    expect(stats.body.activity).toHaveLength(6);
    await get("/api/stats?hours=0").expect(400);
  });
});

describe("replay API", () => {
  it("replays a GET request and stores the comparison", async () => {
    const list = await get("/api/recordings?method=GET").expect(200);
    const id = list.body.items[0].id;
    const replay = await post(`/api/recordings/${id}/replay`, {}).expect(201);
    expect(replay.body.statusCode).toBe(200);
    expect(replay.body.comparison.identical).toBe(true);
    expect(replay.body.targetUrl).toBe(`${targetOrigin}/hello?lang=en`);

    const replays = await get("/api/replays").expect(200);
    expect(replays.body.items[0]).toMatchObject({ id: replay.body.id, method: "GET" });
    const detail = await get(`/api/replays/${replay.body.id}`).expect(200);
    expect(detail.body.recording.id).toBe(id);
    await get("/api/replays/unknown").expect(404);
  });

  it("requires confirmation for POST and validates replay input", async () => {
    const list = await get("/api/recordings?method=POST").expect(200);
    const id = list.body.items[0].id;
    const unconfirmed = await post(`/api/recordings/${id}/replay`, {}).expect(409);
    expect(unconfirmed.body.error.code).toBe("confirmation_required");

    const injection = await post(`/api/recordings/${id}/replay`, {
      confirm: true,
      headers: { "x-evil": "a\r\nb" },
    }).expect(400);
    expect(injection.body.error.code).toBe("validation_error");
    await post(`/api/recordings/${id}/replay`, { confirm: true, unknown: 1 }).expect(400);
    const external = await post(`/api/recordings/${id}/replay`, {
      confirm: true,
      targetUrl: "https://example.com",
    }).expect(403);
    expect(external.body.error.code).toBe("target_not_allowed");

    const ok = await post(`/api/recordings/${id}/replay`, {
      confirm: true,
      headers: { cookie: "sid=fresh" },
    }).expect(201);
    expect(ok.body.requestHeaders.cookie).toBe(REDACTED);
  });

  it("refuses to replay into the TraceBack server itself", async () => {
    const list = await get("/api/recordings?method=GET").expect(200);
    const self = createApp(store, {
      ...config,
      replay: { ...config.replay, blockedOrigins: [targetOrigin] },
    });
    const res = await request(self)
      .post(`/api/recordings/${list.body.items[0].id}/replay`)
      .set(auth)
      .send({})
      .expect(400);
    expect(res.body.error.code).toBe("replay_loop");
  });
});

describe("settings API", () => {
  it("adds, validates and removes custom redaction rules", async () => {
    const settings = await get("/api/settings").expect(200);
    expect(settings.body.redaction.defaultHeaders).toContain("authorization");
    expect(settings.body.replay.allowedHosts).toEqual(["localhost", "127.0.0.1", "::1"]);

    const rule = await post("/api/settings/redaction-rules", { kind: "field", pattern: "ssn" });
    expect(rule.status).toBe(201);
    const badRegex = await post("/api/settings/redaction-rules", { kind: "pattern", pattern: "(" });
    expect(badRegex.status).toBe(400);
    expect(badRegex.body.error.code).toBe("invalid_pattern");

    const after = await get("/api/settings").expect(200);
    expect(after.body.redaction.customRules).toHaveLength(1);
    await request(api)
      .delete(`/api/settings/redaction-rules/${rule.body.id}`)
      .set(auth)
      .expect(204);
    await request(api)
      .delete(`/api/settings/redaction-rules/${rule.body.id}`)
      .set(auth)
      .expect(404);
  });
});

describe("error handling", () => {
  it("rejects malformed JSON and unknown routes with structured errors", async () => {
    const malformed = await request(api)
      .post("/api/settings/redaction-rules")
      .set(auth)
      .set("content-type", "application/json")
      .send("{bad")
      .expect(400);
    expect(malformed.body.error.code).toBe("invalid_json");
    const missing = await get("/api/nope").expect(404);
    expect(missing.body.error.code).toBe("not_found");
  });

  it("rejects oversized request bodies", async () => {
    const res = await post("/api/settings/redaction-rules", {
      kind: "field",
      pattern: "x".repeat(3 * 1024 * 1024),
    }).expect(413);
    expect(res.body.error.code).toBe("payload_too_large");
  });

  it("clears recordings only with explicit confirmation", async () => {
    await request(api).delete("/api/recordings").set(auth).send({}).expect(400);
    const cleared = await request(api)
      .delete("/api/recordings")
      .set(auth)
      .send({ confirm: true })
      .expect(200);
    expect(cleared.body.deleted).toBe(2);
  });
});
