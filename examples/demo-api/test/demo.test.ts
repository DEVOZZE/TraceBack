import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { REDACTED } from "@traceback/shared";
import { TracebackStore } from "@traceback/core";
import { createDemoApp } from "../src/app.js";

const settle = () => new Promise((resolve) => setImmediate(resolve));

let store: TracebackStore;
afterEach(() => store.close());

describe("demo API", () => {
  it("records logins with credentials and tokens redacted", async () => {
    store = new TracebackStore(":memory:");
    const { app } = createDemoApp({ store });
    const res = await request(app)
      .post("/api/login")
      .send({ email: "ada@example.com", password: "demo-password" })
      .expect(200);
    expect(res.body.accessToken).toEqual(expect.any(String));
    await settle();

    const detail = store.getRecording(store.listRecordings().items[0]!.id)!;
    expect(JSON.parse(detail.request.body.content!).password).toBe(REDACTED);
    const body = JSON.parse(detail.response!.body.content!);
    expect(body.accessToken).toBe(REDACTED);
    expect(body.refreshToken).toBe(REDACTED);
    expect(detail.response!.headers["set-cookie"]).toBe(REDACTED);
    expect(detail.response!.body.content).not.toContain(res.body.accessToken);
  });

  it("changes the products response shape behind a feature flag", async () => {
    store = new TracebackStore(":memory:");
    const { app } = createDemoApp({ store });
    const v1 = await request(app).get("/api/products").expect(200);
    expect(Array.isArray(v1.body)).toBe(true);
    await request(app).post("/admin/flags/products-v2").send({ enabled: true }).expect(200);
    const v2 = await request(app).get("/api/products").expect(200);
    expect(v2.body.version).toBe(2);
  });

  it("does not record health checks and validates input", async () => {
    store = new TracebackStore(":memory:");
    const { app } = createDemoApp({ store });
    await request(app).get("/health").expect(200);
    await request(app).post("/api/users").send({ name: "x" }).expect(422);
    await request(app).get("/api/me").expect(401);
    await settle();
    expect(
      store
        .listRecordings()
        .items.map((r) => r.path)
        .sort(),
    ).toEqual(["/api/me", "/api/users"]);
  });
});
