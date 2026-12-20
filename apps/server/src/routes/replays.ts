import { Router } from "express";
import { TracebackError } from "@traceback/core";
import type { TracebackStore } from "@traceback/core";
import { idParam, pageQuery } from "../schemas.js";

export function replaysRouter(store: TracebackStore): Router {
  const router = Router();

  router.get("/", (req, res) => {
    res.json(store.listReplays(pageQuery.parse(req.query)));
  });

  router.get("/:id", (req, res) => {
    const replay = store.getReplay(idParam.parse(req.params).id);
    if (!replay) throw new TracebackError("not_found", "Replay not found.", 404);
    res.json(replay);
  });

  return router;
}
