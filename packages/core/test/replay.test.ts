import type { Server } from "node:http";
import express from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { REDACTED, REPLAY_HEADER } from "@traceback/shared";
import { traceback } from "../src/middleware/traceback.js";
import type { TracebackStore } from "../src/database/store.js";
import { Redactor } from "../src/redaction/redactor.js";
import { DEFAULT_REPLAY_POLICY, resolveTarget } from "../src/replay/policy.js";
import type { ReplayPolicy } from "../src/replay/policy.js";
import { replayRecording } from "../src/replay/replay.js";
import { TracebackError } from "../src/util/errors.js";
import { close, listen, memoryStore, nextTick } from "./helpers.js";

/** A small API whose answers can change between the recording and the replay. */
let version = 1;
let lastSeenHeaders: Record<string, unknown> = {};
let lastBody: unknown = null;
let server: Server;
let origin: string;
let store: TracebackStore;
const policy: ReplayPolicy = { ...DEFAULT_REPLAY_POLICY, defaultTimeoutMs: 2000 };
const redactor = new Redactor();

function buildApp(): express.Express {
  const app = express();
  app.use((req, _res, next) => {
    lastSeenHeaders = req.headers;
    next();
  });
  app.use(traceback({ store }));
  app.use(express.json());
  app.get("/item", (_req, res) => {
    res.json(
      version === 1 ? { id: 1, name: "Alex", tags: ["a"] } : { id: 1, name: "Sam", active: true },
    );
  });
  app.post("/items", (req, res) => {
    lastBody = req.body;
    res.status(201).json({ created: true });
  });
  app.get("/slow", (_req, res) => {
    setTimeout(() => res.json({ late: true }), 1500);
  });
  return app;
}

async function record(
  path: string,
  method: "get" | "post" = "get",
  send?: object,
): Promise<string> {
  const before = store.listRecordings().total;
  const agent = request(origin);
  const req = (method === "post" ? agent.post(path) : agent.get(path))
    .set("authorization", "Bearer secret")
    .set("x-client", "tests");
  await (send ? req.send(send) : req);
  for (let i = 0; i < 20 && store.listRecordings().total === before; i++) await nextTick();
  return store.listRecordings().items[0]!.id;
}

beforeAll(async () => {
  store = memoryStore();
  ({ server, origin } = await listen(buildApp()));
});
afterAll(async () => {
  await close(server);
  store.close();
});
beforeEach(() => {
  version = 1;
});

describe("replayRecording", () => {
  it("replays against the original origin and records the replay separately", async () => {
    const id = await record("/item?x=1");
    const replay = await replayRecording(store, id, {}, policy, redactor);

    expect(replay.statusCode).toBe(200);
    expect(replay.error).toBeNull();
    expect(replay.targetUrl).toBe(`${origin}/item?x=1`);
    expect(replay.comparison?.identical).toBe(true);
    expect(store.listRecordings().total).toBe(1); // the replay itself was not recorded
    expect(store.getRecording(id)!.replays).toHaveLength(1);
    expect(store.getRecording(id)!.replayCount).toBe(1);
    expect(store.listRecordings().items.find((r) => r.id === id)!.replayCount).toBe(1);
    expect(store.listReplays().items[0]).toMatchObject({
      id: replay.id,
      method: "GET",
      url: "/item?x=1",
    });
  });

  it("never forwards redacted credentials, keeps other headers and applies overrides", async () => {
    const id = await record("/item");
    const replay = await replayRecording(store, id, {}, policy, redactor);
    expect(lastSeenHeaders.authorization).toBeUndefined();
    expect(lastSeenHeaders["x-client"]).toBe("tests");
    expect(lastSeenHeaders[REPLAY_HEADER]).toBe(replay.id);
    expect(replay.warnings?.[0]).toContain("authorization");

    const withAuth = await replayRecording(
      store,
      id,
      { headers: { Authorization: "Bearer fresh" } },
      policy,
      redactor,
    );
    expect(lastSeenHeaders.authorization).toBe("Bearer fresh");
    expect(withAuth.requestHeaders.authorization).toBe(REDACTED); // stored redacted
    expect(withAuth.warnings).toBeUndefined();
  });

  it("detects changed, added and removed JSON fields", async () => {
    const id = await record("/item");
    version = 2;
    const replay = await replayRecording(store, id, {}, policy, redactor);
    const comparison = replay.comparison!;
    expect(comparison.identical).toBe(false);
    expect(comparison.body.changes).toEqual([
      { path: ["active"], kind: "added", after: true },
      { path: ["name"], kind: "changed", before: "Alex", after: "Sam" },
      { path: ["tags"], kind: "removed", before: ["a"] },
    ]);
    expect(comparison.timing.replayMs).toBeGreaterThanOrEqual(0);
  });

  it("requires confirmation for state-changing methods and resends the body", async () => {
    const id = await record("/items", "post", { name: "widget", password: "pw" });
    await expect(replayRecording(store, id, {}, policy, redactor)).rejects.toMatchObject({
      code: "confirmation_required",
      status: 409,
    });
    const replay = await replayRecording(store, id, { confirm: true }, policy, redactor);
    expect(replay.statusCode).toBe(201);
    expect(lastBody).toEqual({ name: "widget", password: REDACTED });
    expect(replay.warnings?.some((w) => w.includes("redacted values"))).toBe(true);

    await replayRecording(store, id, { confirm: true, body: '{"name":"other"}' }, policy, redactor);
    expect(lastBody).toEqual({ name: "other" });
  });

  it("stores timeouts as failed replays", async () => {
    const id = await record("/item");
    const original = store.getRecording(id)!;
    store.insertRecordings([
      {
        id: "slow",
        method: "GET",
        url: "/slow",
        path: "/slow",
        targetOrigin: original.targetOrigin,
        startedAt: Date.parse(original.startedAt),
        durationMs: original.durationMs,
        completed: true,
        request: original.request,
        response: original.response,
      },
    ]);
    const replay = await replayRecording(store, "slow", { timeoutMs: 200 }, policy, redactor);
    expect(replay.error?.kind).toBe("timeout");
    expect(replay.statusCode).toBeNull();
    expect(replay.comparison).toBeNull();
    expect(replay.durationMs).toBeLessThan(1400);
  });

  it("stores connection failures as failed replays", async () => {
    const id = await record("/item");
    // Find a port that is certainly closed: open a server, note its port, close it.
    const probe = await listen(express());
    await close(probe.server);
    const replay = await replayRecording(store, id, { targetUrl: probe.origin }, policy, redactor);
    expect(replay.error?.kind).toBe("connection");
    expect(replay.error?.message).toContain("ECONNREFUSED");
  });

  it("rejects invalid input before sending anything", async () => {
    const id = await record("/item");
    const attempt = (input: object, p: ReplayPolicy = policy) =>
      replayRecording(store, id, input, p, redactor).catch((e: TracebackError) => e.code);
    expect(await attempt({ targetUrl: "not a url" })).toBe("invalid_target_url");
    expect(await attempt({ targetUrl: "ftp://localhost/" })).toBe("invalid_target_url");
    expect(await attempt({ targetUrl: "http://user:pw@localhost/" })).toBe("invalid_target_url");
    expect(await attempt({ targetUrl: "http://example.com" })).toBe("target_not_allowed");
    expect(await attempt({ timeoutMs: 0 })).toBe("invalid_timeout");
    expect(await attempt({ timeoutMs: 999_999 })).toBe("invalid_timeout");
    expect(await attempt({ body: "x" })).toBe("body_not_allowed");
    expect(
      await attempt({}, { ...policy, blockedOrigins: [origin.replace("127.0.0.1", "localhost")] }),
    ).toBe("replay_loop");
    await expect(replayRecording(store, "missing", {}, policy, redactor)).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe("resolveTarget", () => {
  it("keeps a path prefix from the target URL", () => {
    expect(
      resolveTarget("/users?a=1", "http://localhost:8080/v2/", DEFAULT_REPLAY_POLICY).toString(),
    ).toBe("http://localhost:8080/v2/users?a=1");
  });

  it("allows any host only when configured", () => {
    const open = { ...DEFAULT_REPLAY_POLICY, allowedHosts: ["*"] };
    expect(resolveTarget("/", "https://api.example.com", open).host).toBe("api.example.com");
    expect(() => resolveTarget("/", "https://api.example.com", DEFAULT_REPLAY_POLICY)).toThrow(
      TracebackError,
    );
  });
});
