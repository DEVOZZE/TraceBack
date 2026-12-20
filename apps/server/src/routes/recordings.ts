import { Router } from "express";
import { replayRecording, TracebackError } from "@traceback/core";
import type { RedactorCache, ReplayPolicy, TracebackStore } from "@traceback/core";
import { clearBody, idParam, recordingListQuery, replayBody } from "../schemas.js";

/** At most this many replays run at the same time. */
const MAX_CONCURRENT_REPLAYS = 4;

export function recordingsRouter(
  store: TracebackStore,
  policy: ReplayPolicy,
  redactors: RedactorCache,
): Router {
  const router = Router();
  let running = 0;

  router.get("/", (req, res) => {
    res.json(store.listRecordings(recordingListQuery.parse(req.query)));
  });

  router.get("/:id", (req, res) => {
    const recording = store.getRecording(idParam.parse(req.params).id);
    if (!recording) throw new TracebackError("not_found", "Recording not found.", 404);
    res.json(recording);
  });

  router.delete("/:id", (req, res) => {
    if (!store.deleteRecording(idParam.parse(req.params).id)) {
      throw new TracebackError("not_found", "Recording not found.", 404);
    }
    res.status(204).end();
  });

  router.delete("/", (req, res) => {
    clearBody.parse(req.body ?? {});
    res.json({ deleted: store.clearRecordings() });
  });

  router.post("/:id/replay", async (req, res) => {
    const { id } = idParam.parse(req.params);
    const input = replayBody.parse(req.body ?? {});
    if (running >= MAX_CONCURRENT_REPLAYS) {
      throw new TracebackError(
        "too_many_replays",
        "Too many replays are running; try again shortly.",
        429,
      );
    }
    running++;
    try {
      res.status(201).json(await replayRecording(store, id, input, policy, redactors.get()));
    } finally {
      running--;
    }
  });

  return router;
}
