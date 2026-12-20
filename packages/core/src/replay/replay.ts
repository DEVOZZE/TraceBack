import { randomUUID } from "node:crypto";
import { REDACTED, SAFE_METHODS } from "@traceback/shared";
import type { ReplayDetail, ReplayRequest } from "@traceback/shared";
import { compareResponses } from "../comparison/compare.js";
import type { TracebackStore } from "../database/store.js";
import type { Redactor } from "../redaction/redactor.js";
import { TracebackError } from "../util/errors.js";
import { buildReplayHeaders } from "./headers.js";
import { sendRequest } from "./http.js";
import { resolveTarget } from "./policy.js";
import type { ReplayPolicy } from "./policy.js";

const BODYLESS_METHODS = new Set(["GET", "HEAD"]);

/**
 * Replays a recorded request, stores the result and its comparison with the
 * original response, and returns the stored replay.
 *
 * Replaying is an explicit, potentially state-changing action: methods other
 * than GET, HEAD and OPTIONS require `confirm: true`. Network failures and
 * timeouts are stored as failed replays rather than thrown.
 */
export async function replayRecording(
  store: TracebackStore,
  recordingId: string,
  input: ReplayRequest,
  policy: ReplayPolicy,
  redactor: Redactor,
): Promise<ReplayDetail> {
  const recording = store.getRecording(recordingId);
  if (!recording) throw new TracebackError("not_found", "Recording not found.", 404);

  const method = recording.method;
  if (!SAFE_METHODS.includes(method) && input.confirm !== true) {
    throw new TracebackError(
      "confirmation_required",
      `${method} requests can change server state. Send "confirm": true to replay it.`,
      409,
    );
  }

  const base = input.targetUrl ?? policy.defaultTargetUrl ?? recording.targetOrigin;
  if (!base) {
    throw new TracebackError(
      "no_target",
      "The recording has no known origin. Provide a target URL for the replay.",
    );
  }
  const url = resolveTarget(recording.url, base, policy);

  const timeoutMs = input.timeoutMs ?? policy.defaultTimeoutMs;
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > policy.maxTimeoutMs) {
    throw new TracebackError(
      "invalid_timeout",
      `The timeout must be between 1 and ${policy.maxTimeoutMs} ms.`,
    );
  }

  const warnings: string[] = [];
  let body: string | null = null;
  if (BODYLESS_METHODS.has(method)) {
    if (input.body !== undefined) {
      throw new TracebackError("body_not_allowed", `${method} requests cannot have a body.`);
    }
  } else if (input.body !== undefined) {
    body = input.body;
  } else {
    const recorded = recording.request.body;
    if (recorded.encoding === "omitted" || recorded.truncated) {
      throw new TracebackError(
        "body_unavailable",
        "The recorded request body was binary or truncated, so it cannot be replayed faithfully. Provide a body.",
        422,
      );
    }
    body = recorded.content;
    if (body?.includes(REDACTED)) {
      warnings.push(
        `The recorded body contains redacted values; they were sent as "${REDACTED}". Provide a body to send real values.`,
      );
    }
  }

  const id = randomUUID();
  const { headers, dropped } = buildReplayHeaders(
    recording.request.headers,
    input.headers ?? {},
    redactor,
    id,
  );
  const redactedHeaders = dropped.filter((d) => d.reason === "redacted").map((d) => d.name);
  if (redactedHeaders.length > 0) {
    warnings.push(
      `Not forwarded because they were redacted: ${redactedHeaders.join(", ")}. Provide them as header overrides if the endpoint needs them.`,
    );
  }

  const startedAt = Date.now();
  const outcome = await sendRequest({
    url,
    method,
    headers,
    body,
    timeoutMs,
    maxResponseBytes: policy.maxResponseBytes,
  });

  const response = outcome.ok
    ? { headers: redactor.headers(outcome.headers), body: redactor.body(outcome.body) }
    : null;
  const comparison =
    outcome.ok && response && recording.response
      ? compareResponses(
          {
            statusCode: recording.response.statusCode,
            headers: recording.response.headers,
            body: recording.response.body,
            durationMs: recording.durationMs,
          },
          {
            statusCode: outcome.statusCode,
            headers: response.headers,
            body: response.body,
            durationMs: outcome.durationMs,
          },
        )
      : null;

  store.insertReplay({
    id,
    recordingId,
    targetUrl: url.toString(),
    startedAt,
    durationMs: outcome.durationMs,
    statusCode: outcome.ok ? outcome.statusCode : null,
    error: outcome.ok ? null : outcome.error,
    requestHeaders: redactor.headers(headers),
    response,
    comparison,
  });

  const stored = store.getReplay(id);
  if (!stored) throw new TracebackError("internal_error", "The replay could not be stored.", 500);
  return warnings.length > 0 ? { ...stored, warnings } : stored;
}
