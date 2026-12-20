import { REDACTED, REPLAY_HEADER } from "@traceback/shared";
import type { HeaderMap } from "@traceback/shared";
import type { Redactor } from "../redaction/redactor.js";

/** Headers that belong to one connection or are recomputed for the new request. */
const NOT_FORWARDED = new Set([
  "connection",
  "keep-alive",
  "proxy-connection",
  "transfer-encoding",
  "te",
  "trailer",
  "upgrade",
  "host",
  "content-length",
  "expect",
  REPLAY_HEADER,
]);

export interface ReplayHeaders {
  headers: Record<string, string>;
  /** Recorded headers that were not forwarded, and why. */
  dropped: Array<{ name: string; reason: "connection" | "redacted" }>;
}

/**
 * Rebuilds the headers for a replay from the recorded ones.
 *
 * Sensitive headers (Authorization, Cookie...) were redacted when recorded,
 * so they are never forwarded; callers can supply fresh values through
 * `overrides`, which always win.
 */
export function buildReplayHeaders(
  recorded: HeaderMap,
  overrides: Record<string, string>,
  redactor: Redactor,
  replayId: string,
): ReplayHeaders {
  const headers: Record<string, string> = {};
  const dropped: ReplayHeaders["dropped"] = [];
  for (const [name, value] of Object.entries(recorded)) {
    if (NOT_FORWARDED.has(name)) {
      if (name !== REPLAY_HEADER) dropped.push({ name, reason: "connection" });
      continue;
    }
    if (redactor.isSensitiveHeader(name) || value.includes(REDACTED)) {
      dropped.push({ name, reason: "redacted" });
      continue;
    }
    headers[name] = value;
  }
  for (const [name, value] of Object.entries(overrides)) {
    const lower = name.toLowerCase();
    if (lower === "host" || lower === "content-length" || lower === REPLAY_HEADER) continue;
    headers[lower] = value;
  }
  headers[REPLAY_HEADER] = replayId;
  const overridden = new Set(Object.keys(overrides).map((n) => n.toLowerCase()));
  return { headers, dropped: dropped.filter((d) => !overridden.has(d.name)) };
}
