import { existsSync } from "node:fs";
import { join } from "node:path";
import express from "express";
import type { Express } from "express";
import { RedactorCache } from "@traceback/core";
import type { TracebackStore } from "@traceback/core";
import type { ServerConfig } from "./config.js";
import { errorHandler, notFound } from "./middleware/errors.js";
import { hostCheck, requireToken, securityHeaders } from "./middleware/security.js";
import { recordingsRouter } from "./routes/recordings.js";
import { replaysRouter } from "./routes/replays.js";
import { settingsRouter } from "./routes/settings.js";
import { statsQuery } from "./schemas.js";

/**
 * Builds the TraceBack API (and, when built, the dashboard). Every /api route
 * except /api/health requires the bearer token.
 */
export function createApp(store: TracebackStore, config: ServerConfig): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(securityHeaders);
  app.use(hostCheck(config));

  const api = express.Router();
  api.use(express.json({ limit: config.maxRequestBytes }));
  api.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  api.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  api.use(requireToken(config.token));

  const redactors = new RedactorCache(store, {}, 2000, (error) =>
    console.error("[traceback] could not load redaction rules:", error),
  );
  api.get("/stats", (req, res) => {
    res.json(store.stats(statsQuery.parse(req.query)));
  });
  api.use("/recordings", recordingsRouter(store, config.replay, redactors));
  api.use("/replays", replaysRouter(store));
  api.use("/settings", settingsRouter(store, config));
  api.use(notFound);
  app.use("/api", api);

  if (config.dashboardDir) {
    const index = join(config.dashboardDir, "index.html");
    app.use(express.static(config.dashboardDir, { index: false, maxAge: "1h" }));
    // Client-side routes all serve the single-page app.
    app.get(/^\/(?!api\/).*/, (_req, res) => {
      if (existsSync(index)) res.sendFile(index);
      else res.status(404).send("Dashboard not built. Run `npm run build`.");
    });
  }

  app.use(errorHandler);
  return app;
}
