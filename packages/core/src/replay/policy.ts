import { DEFAULT_MAX_BODY_BYTES } from "../config.js";
import { TracebackError } from "../util/errors.js";

export interface ReplayPolicy {
  /** Hostnames replays may be sent to; "*" allows any host. */
  allowedHosts: string[];
  /** Target used when a replay does not specify one (falls back to the recorded origin). */
  defaultTargetUrl: string | null;
  defaultTimeoutMs: number;
  maxTimeoutMs: number;
  /** Maximum response bytes stored per replay. */
  maxResponseBytes: number;
  /**
   * Origins that must never be replayed to, typically the TraceBack server
   * itself, so a replay cannot trigger another replay.
   */
  blockedOrigins: string[];
}

export const DEFAULT_REPLAY_POLICY: ReplayPolicy = {
  allowedHosts: ["localhost", "127.0.0.1", "::1"],
  defaultTargetUrl: null,
  defaultTimeoutMs: 10_000,
  maxTimeoutMs: 60_000,
  maxResponseBytes: DEFAULT_MAX_BODY_BYTES,
  blockedOrigins: [],
};

function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^\[|\]$/g, "");
}

function isLoopback(hostname: string): boolean {
  const h = normalizeHost(hostname);
  return h === "localhost" || h === "::1" || /^127\.\d+\.\d+\.\d+$/.test(h);
}

function effectivePort(url: URL): string {
  return url.port || (url.protocol === "https:" ? "443" : "80");
}

/**
 * Builds the URL a recording is replayed to and enforces the policy:
 * http(s) only, no embedded credentials, host on the allowlist, and never
 * one of the blocked origins.
 *
 * `base` may include a path prefix: base "http://api:8080/v2" and recorded
 * URL "/users?x=1" give "http://api:8080/v2/users?x=1".
 */
export function resolveTarget(recordedUrl: string, base: string, policy: ReplayPolicy): URL {
  let parsed: URL;
  try {
    parsed = new URL(base);
  } catch {
    throw new TracebackError("invalid_target_url", `"${base}" is not a valid absolute URL.`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new TracebackError("invalid_target_url", "Replay targets must use http or https.");
  }
  if (parsed.username || parsed.password) {
    throw new TracebackError(
      "invalid_target_url",
      "Replay targets must not contain credentials; send them as headers instead.",
    );
  }
  const host = normalizeHost(parsed.hostname);
  const allowed = policy.allowedHosts.some((h) => h === "*" || normalizeHost(h) === host);
  if (!allowed) {
    throw new TracebackError(
      "target_not_allowed",
      `Replaying to "${host}" is not allowed. Add it to TRACEBACK_REPLAY_ALLOWED_HOSTS to permit it.`,
      403,
    );
  }
  for (const blocked of policy.blockedOrigins) {
    const b = new URL(blocked);
    const sameHost =
      normalizeHost(b.hostname) === host || (isLoopback(b.hostname) && isLoopback(host));
    if (sameHost && effectivePort(b) === effectivePort(parsed)) {
      throw new TracebackError(
        "replay_loop",
        "The target is the TraceBack server itself; replaying to it could loop.",
      );
    }
  }
  const prefix = parsed.pathname.replace(/\/+$/, "");
  const path = recordedUrl.startsWith("/") ? recordedUrl : `/${recordedUrl}`;
  return new URL(`${parsed.origin}${prefix}${path}`);
}
