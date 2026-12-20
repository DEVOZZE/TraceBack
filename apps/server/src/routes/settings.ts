import { Router } from "express";
import {
  DEFAULT_SENSITIVE_FIELD_FRAGMENTS,
  DEFAULT_SENSITIVE_FIELD_NAMES,
  DEFAULT_SENSITIVE_HEADERS,
  DEFAULT_VALUE_PATTERNS,
  TracebackError,
  validateRule,
} from "@traceback/core";
import type { TracebackStore } from "@traceback/core";
import type { Settings } from "@traceback/shared";
import type { ServerConfig } from "../config.js";
import { idParam, ruleBody } from "../schemas.js";

export function settingsRouter(store: TracebackStore, config: ServerConfig): Router {
  const router = Router();

  router.get("/", (_req, res) => {
    const { replay } = config;
    const settings: Settings = {
      replay: {
        allowedHosts: replay.allowedHosts,
        defaultTargetUrl: replay.defaultTargetUrl,
        defaultTimeoutMs: replay.defaultTimeoutMs,
        maxTimeoutMs: replay.maxTimeoutMs,
        maxResponseBytes: replay.maxResponseBytes,
      },
      redaction: {
        defaultHeaders: DEFAULT_SENSITIVE_HEADERS,
        defaultFields: [...DEFAULT_SENSITIVE_FIELD_FRAGMENTS, ...DEFAULT_SENSITIVE_FIELD_NAMES],
        defaultPatterns: DEFAULT_VALUE_PATTERNS.map((p) => p.name),
        customRules: store.listRedactionRules(),
      },
      database: { path: store.path },
    };
    res.json(settings);
  });

  router.post("/redaction-rules", (req, res) => {
    const { kind, pattern } = ruleBody.parse(req.body ?? {});
    res.status(201).json(store.addRedactionRule(kind, validateRule(kind, pattern)));
  });

  router.delete("/redaction-rules/:id", (req, res) => {
    if (!store.deleteRedactionRule(idParam.parse(req.params).id)) {
      throw new TracebackError("not_found", "Redaction rule not found.", 404);
    }
    res.status(204).end();
  });

  return router;
}
