import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import express from "express";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { REDACTED, REPLAY_HEADER } from "@traceback/shared";
import { traceback } from "../src/middleware/traceback.js";
import { TracebackStore } from "../src/database/store.js";
import { memoryStore, nextTick } from "./helpers.js";

function demoApp(store: TracebackStore, options: Parameters<typeof traceback>[0] = {}) {
  const app = express();
  const recorder = traceback({ store, ...options });
  app.use(recorder);
  app.use(express.json());
  app.get("/users", (_req, res) => {
    res.set("x-trace", "1").json([{ id: 1, name: "Alex" }]);
  });
  app.post("/login", (req, res) => {
    res.status(201).json({ user: req.body.user, accessToken: "secret-token" });
  });
  app.get("/stream", (_req, res) => {
    res.type("text/plain");
    res.write("hello ");
    res.write(Buffer.from("streamed "));
    res.end("world");
  });
  app.get("/big", (_req, res) => {
    res.type("text/plain").send("x".repeat(5000));
  });
  app.get("/boom", () => {
    throw new Error("boom");
  });
  return { app, recorder };
}

let store: TracebackStore;
afterEach(() => store?.close());

describe("traceback middleware", () => {
  it("records method, URL, query, headers, status, body and duration", async () => {
    store = memoryStore();
    const { app } = demoApp(store);
    const res = await request(app)
      .get("/users?page=2&tag=a&tag=b")
      .set("accept", "application/json");
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ id: 1, name: "Alex" }]);
    await nextTick();

    const page = store.listRecordings();
    expect(page.total).toBe(1);
    const detail = store.getRecording(page.items[0]!.id)!;
    expect(detail).toMatchObject({
      method: "GET",
      url: "/users?page=2&tag=a&tag=b",
      path: "/users",
      statusCode: 200,
      completed: true,
      replayCount: 0,
    });
    expect(detail.targetOrigin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(detail.durationMs).toBeGreaterThanOrEqual(0);
    expect(detail.request.query).toEqual({ page: "2", tag: ["a", "b"] });
    expect(detail.request.headers.accept).toBe("application/json");
    expect(detail.response!.headers["x-trace"]).toBe("1");
    expect(detail.response!.headers["content-type"]).toContain("application/json");
    expect(JSON.parse(detail.response!.body.content!)).toEqual([{ id: 1, name: "Alex" }]);
  });

  it("captures the raw request body without disturbing the app's body parser", async () => {
    store = memoryStore();
    const { app } = demoApp(store);
    const res = await request(app)
      .post("/login")
      .set("authorization", "Bearer abc")
      .send({ user: "ada", password: "hunter2" });
    expect(res.status).toBe(201);
    expect(res.body.user).toBe("ada");
    await nextTick();

    const detail = store.getRecording(store.listRecordings().items[0]!.id)!;
    expect(detail.request.headers.authorization).toBe(REDACTED);
    expect(JSON.parse(detail.request.body.content!)).toEqual({ user: "ada", password: REDACTED });
    expect(JSON.parse(detail.response!.body.content!)).toEqual({
      user: "ada",
      accessToken: REDACTED,
    });
  });

  it("falls back to the parsed body when registered after the body parser", async () => {
    store = memoryStore();
    const app = express();
    app.use(express.json());
    app.use(traceback({ store }));
    app.post("/echo", (req, res) => res.json(req.body));
    await request(app).post("/echo").send({ a: 1 });
    await nextTick();
    const detail = store.getRecording(store.listRecordings().items[0]!.id)!;
    expect(JSON.parse(detail.request.body.content!)).toEqual({ a: 1 });
  });

  it("captures streamed responses written in several chunks", async () => {
    store = memoryStore();
    const { app } = demoApp(store);
    const res = await request(app).get("/stream");
    expect(res.text).toBe("hello streamed world");
    await nextTick();
    const detail = store.getRecording(store.listRecordings().items[0]!.id)!;
    expect(detail.response!.body.content).toBe("hello streamed world");
  });

  it("truncates bodies above the size limit but keeps the full size", async () => {
    store = memoryStore();
    const { app } = demoApp(store, { maxBodyBytes: 100 });
    const res = await request(app).get("/big");
    expect(res.text).toHaveLength(5000);
    await nextTick();
    const body = store.getRecording(store.listRecordings().items[0]!.id)!.response!.body;
    expect(body).toMatchObject({ truncated: true, size: 5000 });
    expect(body.content).toHaveLength(100);
  });

  it("records server errors", async () => {
    store = memoryStore();
    const { app } = demoApp(store);
    await request(app).get("/boom").expect(500);
    await nextTick();
    expect(store.listRecordings().items[0]).toMatchObject({ path: "/boom", statusCode: 500 });
  });

  it("does not record replayed requests or ignored paths", async () => {
    store = memoryStore();
    const { app } = demoApp(store, { ignore: ["/stream", /^\/big/] });
    await request(app).get("/users").set(REPLAY_HEADER, "r1");
    await request(app).get("/stream");
    await request(app).get("/big");
    await nextTick();
    expect(store.listRecordings().total).toBe(0);
  });

  it("does nothing when disabled", async () => {
    store = memoryStore();
    const { app, recorder } = demoApp(store, { enabled: false });
    await request(app).get("/users").expect(200);
    await nextTick();
    expect(recorder.store).toBeNull();
    expect(store.listRecordings().total).toBe(0);
  });

  it("reports storage failures to onError without breaking the request", async () => {
    store = memoryStore();
    const errors: unknown[] = [];
    const { app } = demoApp(store, { onError: (e) => errors.push(e) });
    store.close();
    await request(app).get("/users").expect(200);
    await nextTick();
    expect(errors.length).toBeGreaterThan(0);
  });

  it("applies redaction rules added to the store", async () => {
    store = memoryStore();
    store.addRedactionRule("header", "x-tenant");
    const { app } = demoApp(store, { rulesRefreshMs: 0 });
    await request(app).get("/users").set("x-tenant", "acme");
    await nextTick();
    const detail = store.getRecording(store.listRecordings().items[0]!.id)!;
    expect(detail.request.headers["x-tenant"]).toBe(REDACTED);
  });
});

describe("SQLite persistence", () => {
  it("keeps recordings in the database file across restarts", async () => {
    const dir = mkdtempSync(join(tmpdir(), "traceback-"));
    const path = join(dir, "nested", "traceback.db");
    try {
      const app = express();
      const recorder = traceback({ dbPath: path });
      app.use(recorder);
      app.get("/ping", (_req, res) => res.send("pong"));
      await request(app).get("/ping");
      await nextTick();
      recorder.close();

      store = new TracebackStore(path);
      const page = store.listRecordings();
      expect(page.total).toBe(1);
      expect(store.getRecording(page.items[0]!.id)!.response!.body.content).toBe("pong");
    } finally {
      store?.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("filters, searches, sorts and paginates the history", async () => {
    store = memoryStore();
    const base = Date.now();
    const make = (i: number, method: string, status: number, duration: number) => ({
      id: `r${i}`,
      method,
      url: `/items/${i}?q=${i % 2 === 0 ? "even" : "odd"}`,
      path: `/items/${i}`,
      targetOrigin: "http://localhost:3000",
      startedAt: base + i,
      durationMs: duration,
      completed: true,
      request: {
        query: {},
        headers: {},
        body: {
          content: null,
          encoding: "none" as const,
          size: 0,
          truncated: false,
          contentType: null,
        },
      },
      response: {
        statusCode: status,
        headers: {},
        body: {
          content: null,
          encoding: "none" as const,
          size: 0,
          truncated: false,
          contentType: null,
        },
      },
    });
    store.insertRecordings([
      make(1, "GET", 200, 30),
      make(2, "POST", 201, 10),
      make(3, "GET", 404, 50),
      make(4, "DELETE", 500, 20),
    ]);

    expect(store.listRecordings().items.map((r) => r.id)).toEqual(["r4", "r3", "r2", "r1"]);
    expect(store.listRecordings({ method: "get" }).total).toBe(2);
    expect(store.listRecordings({ status: "2xx" }).total).toBe(2);
    expect(store.listRecordings({ status: "404" }).items[0]!.id).toBe("r3");
    expect(store.listRecordings({ status: "failed" }).total).toBe(2);
    expect(store.listRecordings({ search: "EVEN" }).total).toBe(2);
    expect(store.listRecordings({ search: "100%" }).total).toBe(0);
    expect(store.listRecordings({ sort: "duration", order: "asc" }).items.map((r) => r.id)).toEqual(
      ["r2", "r4", "r1", "r3"],
    );
    const second = store.listRecordings({ page: 2, pageSize: 3 });
    expect(second).toMatchObject({ total: 4, page: 2, pageSize: 3 });
    expect(second.items).toHaveLength(1);
    expect(() => store.listRecordings({ status: "7xx" })).toThrow(/Unknown status filter/);

    const stats = store.stats({ now: base + 10 });
    expect(stats).toMatchObject({ totalRecordings: 4, successful: 2, failed: 2, totalReplays: 0 });
    expect(stats.averageDurationMs).toBe(27.5);
    expect(stats.activity.at(-1)!.requests).toBe(4);

    expect(store.deleteRecording("r1")).toBe(true);
    expect(store.clearRecordings()).toBe(3);
  });
});
