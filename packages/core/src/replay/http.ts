import { performance } from "node:perf_hooks";
import type { CapturedBody, HeaderMap, ReplayError } from "@traceback/shared";
import { captureBody } from "../util/body.js";
import { headersFromFetch } from "../util/headers.js";

export interface HttpRequest {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: string | null;
  timeoutMs: number;
  maxResponseBytes: number;
}

export type HttpOutcome =
  | { ok: true; statusCode: number; headers: HeaderMap; body: CapturedBody; durationMs: number }
  | { ok: false; error: ReplayError; durationMs: number };

const CONNECTION_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ENOTFOUND",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EAI_AGAIN",
  "EPIPE",
  "UND_ERR_SOCKET",
  "UND_ERR_CLOSED",
]);

function classify(error: unknown, timeoutMs: number): ReplayError {
  const err = error as {
    name?: string;
    message?: string;
    cause?: { code?: string; message?: string };
  };
  if (
    err.name === "TimeoutError" ||
    err.name === "AbortError" ||
    err.cause?.code === "UND_ERR_CONNECT_TIMEOUT"
  ) {
    return { kind: "timeout", message: `No complete response within ${timeoutMs} ms.` };
  }
  const code = err.cause?.code;
  if (code && CONNECTION_CODES.has(code)) {
    return { kind: "connection", message: `${code}: ${err.cause?.message ?? "connection failed"}` };
  }
  return { kind: "unknown", message: err.cause?.message ?? err.message ?? String(error) };
}

/** Reads at most `limit` bytes of a response body, then stops reading. */
async function readLimited(
  response: Response,
  limit: number,
): Promise<{ bytes: Uint8Array; size: number }> {
  if (!response.body) return { bytes: new Uint8Array(0), size: 0 };
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let kept = 0;
  let seen = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    seen += value.length;
    if (kept < limit) {
      const part = value.subarray(0, limit - kept);
      chunks.push(part);
      kept += part.length;
    }
    if (seen > limit) {
      await reader.cancel();
      break;
    }
  }
  const declared = Number(response.headers.get("content-length"));
  const size = Number.isFinite(declared) && declared > seen ? declared : seen;
  return { bytes: Buffer.concat(chunks, kept), size };
}

/**
 * Sends one HTTP request with a hard timeout covering the whole exchange
 * (connect, headers and body). Redirects are not followed, so the replayed
 * response is compared exactly as the server sent it.
 */
export async function sendRequest(req: HttpRequest): Promise<HttpOutcome> {
  const t0 = performance.now();
  const elapsed = () => Math.round((performance.now() - t0) * 1000) / 1000;
  try {
    const response = await fetch(req.url, {
      method: req.method,
      headers: req.headers,
      body: req.body,
      redirect: "manual",
      signal: AbortSignal.timeout(req.timeoutMs),
    });
    const { bytes, size } = await readLimited(response, req.maxResponseBytes);
    const headers = headersFromFetch(response.headers);
    return {
      ok: true,
      statusCode: response.status,
      headers,
      body: captureBody(bytes, size, headers["content-type"] ?? null, req.maxResponseBytes),
      durationMs: elapsed(),
    };
  } catch (error) {
    return { ok: false, error: classify(error, req.timeoutMs), durationMs: elapsed() };
  }
}
