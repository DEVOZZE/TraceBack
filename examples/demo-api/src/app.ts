import { randomBytes, randomInt } from "node:crypto";
import express from "express";
import type { Express, NextFunction, Request, Response } from "express";
import { traceback } from "@traceback/core";
import type { TracebackOptions } from "@traceback/core";

interface User {
  id: number;
  name: string;
  email: string;
  role: "admin" | "member";
}

const SEED_USERS: User[] = [
  { id: 1, name: "Ada Lovelace", email: "ada@example.com", role: "admin" },
  { id: 2, name: "Alan Turing", email: "alan@example.com", role: "member" },
  { id: 3, name: "Grace Hopper", email: "grace@example.com", role: "member" },
];

const PRODUCTS = [
  { id: "p-1", name: "Mechanical keyboard", price: 129, stock: 14 },
  { id: "p-2", name: "USB-C dock", price: 89.5, stock: 0 },
  { id: "p-3", name: "27in monitor", price: 299, stock: 6 },
];

/**
 * A small API for trying TraceBack. Several endpoints are deliberately
 * non-deterministic or stateful so replays show real differences.
 */
export function createDemoApp(recording: TracebackOptions = {}): {
  app: Express;
  recorder: ReturnType<typeof traceback>;
} {
  const app = express();
  const recorder = traceback({ ignore: ["/health"], ...recording });
  const users = new Map(SEED_USERS.map((u) => [u.id, { ...u }]));
  const sessions = new Set<string>();
  let nextId = SEED_USERS.length + 1;
  let productsV2 = false;

  app.disable("x-powered-by");
  app.use(recorder);
  app.use(express.json({ limit: "100kb" }));
  app.use(express.urlencoded({ extended: false, limit: "100kb" }));

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  // --- Users: stateful CRUD -------------------------------------------------
  app.get("/api/users", (req, res) => {
    const role = req.query.role;
    const list = [...users.values()].filter((u) => !role || u.role === role);
    res.json({ data: list, total: list.length });
  });

  app.get("/api/users/:id", (req, res) => {
    const user = users.get(Number(req.params.id));
    if (!user) {
      res.status(404).json({ error: "user_not_found" });
      return;
    }
    res.json(user);
  });

  app.post("/api/users", (req, res) => {
    const { name, email, role = "member" } = (req.body ?? {}) as Partial<User>;
    if (typeof name !== "string" || typeof email !== "string" || !email.includes("@")) {
      res.status(422).json({ error: "validation_failed", fields: ["name", "email"] });
      return;
    }
    const user: User = { id: nextId++, name, email, role: role === "admin" ? "admin" : "member" };
    users.set(user.id, user);
    res.status(201).location(`/api/users/${user.id}`).json(user);
  });

  app.patch("/api/users/:id", (req, res) => {
    const user = users.get(Number(req.params.id));
    if (!user) {
      res.status(404).json({ error: "user_not_found" });
      return;
    }
    const { name, email } = (req.body ?? {}) as Partial<User>;
    if (typeof name === "string") user.name = name;
    if (typeof email === "string") user.email = email;
    res.json(user);
  });

  app.delete("/api/users/:id", (req, res) => {
    if (!users.delete(Number(req.params.id))) {
      res.status(404).json({ error: "user_not_found" });
      return;
    }
    res.status(204).end();
  });

  // --- Auth: shows redaction of credentials and tokens ---------------------
  app.post("/api/login", (req, res) => {
    const { email, password } = (req.body ?? {}) as { email?: string; password?: string };
    const user = [...users.values()].find((u) => u.email === email);
    if (!user || password !== "demo-password") {
      res.status(401).json({ error: "invalid_credentials" });
      return;
    }
    const accessToken = randomBytes(24).toString("base64url");
    sessions.add(accessToken);
    res
      .cookie("session", accessToken, { httpOnly: true, sameSite: "strict" })
      .json({ accessToken, refreshToken: randomBytes(24).toString("base64url"), user });
  });

  const requireAuth = (req: Request, res: Response, next: NextFunction) => {
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    if (!token || !sessions.has(token)) {
      res.status(401).json({ error: "unauthorized" });
      return;
    }
    next();
  };

  app.get("/api/me", requireAuth, (_req, res) => {
    res.json({ id: 1, name: "Ada Lovelace", plan: "pro" });
  });

  // --- Non-deterministic endpoints -----------------------------------------
  app.get("/api/time", (_req, res) => {
    res.json({ now: new Date().toISOString(), timezone: "UTC" });
  });

  app.get("/api/random", (_req, res) => {
    res.json({ value: randomInt(1000), seed: randomBytes(4).toString("hex") });
  });

  app.get("/api/slow", (req, res) => {
    const ms = Math.min(Math.max(Number(req.query.ms) || 500, 0), 5000);
    setTimeout(() => res.json({ delayedMs: ms }), ms);
  });

  app.get("/api/flaky", (_req, res) => {
    if (randomInt(2) === 0) res.status(503).json({ error: "upstream_unavailable", retryAfter: 1 });
    else res.json({ ok: true });
  });

  app.get("/api/report.txt", (_req, res) => {
    const lines = [
      "Daily report",
      "============",
      `generated: ${new Date().toISOString()}`,
      `users: ${users.size}`,
      `products in stock: ${PRODUCTS.filter((p) => p.stock > 0).length}`,
    ];
    res.type("text/plain").send(lines.join("\n"));
  });

  // --- Feature flag that changes a response's shape ------------------------
  app.get("/api/products", (_req, res) => {
    if (!productsV2) {
      res.json(PRODUCTS);
      return;
    }
    res.json({
      items: PRODUCTS.map(({ price, stock, ...p }) => ({
        ...p,
        price: { amount: price, currency: "USD" },
        available: stock > 0,
      })),
      version: 2,
    });
  });

  app.post("/admin/flags/products-v2", (req, res) => {
    productsV2 = Boolean((req.body as { enabled?: unknown } | undefined)?.enabled);
    res.json({ productsV2 });
  });

  app.use((_req, res) => {
    res.status(404).json({ error: "not_found" });
  });

  return { app, recorder };
}
