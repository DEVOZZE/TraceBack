import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { REPLAY_HEADER } from "@traceback/shared";
import type { CapturedBody, QueryMap } from "@traceback/shared";
import { DEFAULT_DB_PATH, DEFAULT_MAX_BODY_BYTES, envNumber } from "../config.js";
import { TracebackStore } from "../database/store.js";
import type { NewRecording } from "../database/store.js";
import { RedactorCache } from "../redaction/cache.js";
import type { RedactionConfig } from "../redaction/redactor.js";
import { BoundedBuffer, captureBody } from "../util/body.js";
import { normalizeHeaders } from "../util/headers.js";
import { RecordingWriter } from "./writer.js";

export interface TracebackOptions {
  /** SQLite file to record into. Defaults to `$TRACEBACK_DB` or `./data/traceback.db`. */
  dbPath?: string;
  /** Use an existing store instead of opening `dbPath`. */
  store?: TracebackStore;
  /**
   * Turn recording on or off. Defaults to `$TRACEBACK_ENABLED` when set,
   * otherwise on unless `NODE_ENV` is "production".
   */
  enabled?: boolean;
  /** Maximum bytes stored per request body and per response body (default 64 KiB). */
  maxBodyBytes?: number;
  /** Extra redaction rules on top of the built-in defaults. */
  redaction?: RedactionConfig;
  /** Requests not to record: path prefixes, regular expressions or a predicate. */
  ignore?: Array<string | RegExp> | ((req: Request) => boolean);
  /**
   * Origin to record as the replay target, e.g. "http://localhost:3000".
   * Defaults to the request's protocol and Host header.
   */
  targetOrigin?: string;
  /** How often redaction rules added in the dashboard are re-read (default 5000 ms). */
  rulesRefreshMs?: number;
  /** Called when recording fails. Recording errors never break the request. */
  onError?: (error: unknown) => void;
}

export interface TracebackMiddleware extends RequestHandler {
  /** The store recordings are written to (null when disabled). */
  readonly store: TracebackStore | null;
  /** Writes queued recordings now. */
  flush(): void;
  /** Flushes and closes the database if the middleware opened it. */
  close(): void;
}

type Emitter = { emit: (event: string | symbol, ...args: unknown[]) => boolean };

function isEnabled(option: boolean | undefined): boolean {
  if (option !== undefined) return option;
  const env = process.env.TRACEBACK_ENABLED?.toLowerCase();
  if (env === "true" || env === "1") return true;
  if (env === "false" || env === "0") return false;
  return process.env.NODE_ENV !== "production";
}

function defaultOnError(error: unknown): void {
  console.warn("[traceback] failed to record a request:", error);
}

function toBuffer(chunk: unknown, encoding?: unknown): Buffer | null {
  if (typeof chunk === "string") {
    return Buffer.from(chunk, typeof encoding === "string" ? (encoding as BufferEncoding) : "utf8");
  }
  if (chunk instanceof Uint8Array) return Buffer.from(chunk.buffer, chunk.byteOffset, chunk.length);
  return null;
}

function parseQuery(search: URLSearchParams): QueryMap {
  const query: QueryMap = {};
  for (const key of new Set(search.keys())) {
    const values = search.getAll(key);
    query[key] = values.length === 1 ? values[0]! : values;
  }
  return query;
}

/** Body of a request whose stream was consumed before TraceBack saw it. */
function bodyFromParsed(req: Request, limit: number): CapturedBody | null {
  const parsed: unknown = req.body;
  const contentType = req.headers["content-type"] ?? null;
  let bytes: Buffer | null = null;
  if (Buffer.isBuffer(parsed)) bytes = parsed;
  else if (typeof parsed === "string") bytes = Buffer.from(parsed, "utf8");
  else if (parsed !== undefined && parsed !== null && typeof parsed === "object") {
    const hasBody =
      Number(req.headers["content-length"] ?? 0) > 0 || Object.keys(parsed).length > 0;
    if (hasBody) bytes = Buffer.from(JSON.stringify(parsed), "utf8");
  }
  return bytes ? captureBody(bytes, bytes.length, contentType, limit) : null;
}

/**
 * Express middleware that records every request and response to SQLite.
 *
 * ```ts
 * app.use(traceback());
 * app.use(express.json());
 * ```
 *
 * Register it before body parsers to capture the exact request bytes; after
 * them it falls back to the parsed `req.body`. Recording happens after the
 * response has been sent, and errors are reported to `onError` instead of
 * affecting the request.
 */
export function traceback(options: TracebackOptions = {}): TracebackMiddleware {
  if (!isEnabled(options.enabled)) {
    const passthrough = ((_req: Request, _res: Response, next: NextFunction) =>
      next()) as RequestHandler;
    return Object.assign(passthrough, { store: null, flush: () => {}, close: () => {} });
  }

  const onError = options.onError ?? defaultOnError;
  const ownsStore = options.store === undefined;
  const store =
    options.store ??
    new TracebackStore(options.dbPath ?? process.env.TRACEBACK_DB ?? DEFAULT_DB_PATH);
  const limit =
    options.maxBodyBytes ?? envNumber("TRACEBACK_MAX_BODY_BYTES", DEFAULT_MAX_BODY_BYTES);
  const writer = new RecordingWriter(store, onError);
  const redactors = new RedactorCache(
    store,
    options.redaction ?? {},
    options.rulesRefreshMs ?? 5000,
    onError,
  );
  const ignore = options.ignore;
  const shouldIgnore = (req: Request): boolean => {
    if (!ignore) return false;
    if (typeof ignore === "function") return ignore(req);
    const path = req.path;
    return ignore.some((rule) =>
      typeof rule === "string" ? path.startsWith(rule) : rule.test(path),
    );
  };

  const middleware = function tracebackMiddleware(req: Request, res: Response, next: NextFunction) {
    // Replays sent by TraceBack are stored as replays, not as new recordings.
    if (req.headers[REPLAY_HEADER] !== undefined || shouldIgnore(req)) return next();

    const startedAt = Date.now();
    const t0 = performance.now();
    const originalUrl = req.originalUrl || req.url;

    // Observe request body chunks as the app's own parser reads them. Wrapping
    // `emit` (instead of adding a "data" listener) never switches the stream
    // into flowing mode, so it cannot steal data from the application.
    const requestBytes = new BoundedBuffer(limit);
    const emitter = req as unknown as Emitter;
    const originalEmit = emitter.emit;
    emitter.emit = function (this: unknown, event: string | symbol, ...args: unknown[]) {
      if (event === "data") {
        const chunk = toBuffer(args[0]);
        if (chunk) requestBytes.push(chunk);
      }
      return originalEmit.call(this, event, ...args);
    };

    // Mirror response chunks without changing what is sent.
    const responseBytes = new BoundedBuffer(limit);
    const originalWrite = res.write;
    const originalEnd = res.end;
    res.write = function (this: Response, chunk: unknown, ...rest: unknown[]) {
      const buffer = toBuffer(chunk, rest[0]);
      if (buffer) responseBytes.push(buffer);
      return (originalWrite as (...a: unknown[]) => boolean).call(this, chunk, ...rest);
    } as Response["write"];
    res.end = function (this: Response, ...args: unknown[]) {
      if (typeof args[0] !== "function") {
        const buffer = toBuffer(args[0], args[1]);
        if (buffer) responseBytes.push(buffer);
      }
      return (originalEnd as (...a: unknown[]) => Response).apply(this, args);
    } as Response["end"];

    let finished = false;
    const finalize = (completed: boolean) => {
      if (finished) return;
      finished = true;
      emitter.emit = originalEmit;
      const durationMs = Math.round((performance.now() - t0) * 1000) / 1000;
      try {
        writer.push(buildRecording(completed, durationMs));
      } catch (error) {
        onError(error);
      }
    };

    const buildRecording = (completed: boolean, durationMs: number): NewRecording => {
      const redactor = redactors.get();
      const requestContentType = req.headers["content-type"] ?? null;
      const requestBody =
        requestBytes.size > 0
          ? captureBody(requestBytes.bytes(), requestBytes.size, requestContentType, limit)
          : (bodyFromParsed(req, limit) ??
            captureBody(new Uint8Array(0), 0, requestContentType, limit));
      const url = redactor.url(originalUrl);
      const queryIndex = url.indexOf("?");
      const host = req.headers.host;
      const responseContentType = res.getHeader("content-type");

      return {
        id: randomUUID(),
        method: req.method.toUpperCase(),
        url,
        path: queryIndex === -1 ? url : url.slice(0, queryIndex),
        targetOrigin: options.targetOrigin ?? (host ? `${req.protocol}://${host}` : null),
        startedAt,
        durationMs,
        completed,
        request: {
          query: redactor.query(parseQuery(new URL(originalUrl, "http://localhost").searchParams)),
          headers: redactor.headers(normalizeHeaders(req.headers)),
          body: redactor.body(requestBody),
        },
        response: res.headersSent
          ? {
              statusCode: res.statusCode,
              headers: redactor.headers(normalizeHeaders(res.getHeaders())),
              body: redactor.body(
                captureBody(
                  responseBytes.bytes(),
                  responseBytes.size,
                  typeof responseContentType === "string" ? responseContentType : null,
                  limit,
                ),
              ),
            }
          : null,
      };
    };

    res.once("finish", () => finalize(true));
    res.once("close", () => finalize(res.writableFinished));
    next();
  } as RequestHandler;

  return Object.assign(middleware, {
    store,
    flush: () => writer.flush(),
    close: () => {
      writer.flush();
      if (ownsStore) store.close();
    },
  });
}
