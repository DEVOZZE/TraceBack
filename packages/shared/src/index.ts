/**
 * Types shared by the TraceBack core library, API server and dashboard.
 * Everything here is plain data that crosses the HTTP boundary as JSON.
 */

/** Header name sent on every replayed request. The middleware never records requests carrying it. */
export const REPLAY_HEADER = "x-traceback-replay";

/** Placeholder written in place of any redacted value. */
export const REDACTED = "[REDACTED]";

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

/** Methods that are safe to replay without an explicit confirmation. */
export const SAFE_METHODS: readonly string[] = ["GET", "HEAD", "OPTIONS"];

export type HeaderMap = Record<string, string>;
export type QueryMap = Record<string, string | string[]>;

/**
 * How a body was stored.
 * - `utf8`: `content` holds the (possibly truncated, redacted) text.
 * - `omitted`: the body was binary or not valid UTF-8, so only its size is kept.
 * - `none`: there was no body.
 */
export type BodyEncoding = "utf8" | "omitted" | "none";

export interface CapturedBody {
  content: string | null;
  encoding: BodyEncoding;
  /** Size of the full body in bytes (may exceed what was stored). */
  size: number;
  truncated: boolean;
  contentType: string | null;
}

export interface RecordingSummary {
  id: string;
  method: string;
  /** Path plus query string, with sensitive query values redacted. */
  url: string;
  path: string;
  /** Origin the request was sent to, e.g. `http://localhost:3000`. */
  targetOrigin: string | null;
  statusCode: number | null;
  durationMs: number | null;
  /** ISO-8601 timestamp of when the request arrived. */
  startedAt: string;
  /** False when the client disconnected before the response finished. */
  completed: boolean;
  replayCount: number;
}

export interface RecordedRequest {
  query: QueryMap;
  headers: HeaderMap;
  body: CapturedBody;
}

export interface RecordedResponse {
  statusCode: number;
  headers: HeaderMap;
  body: CapturedBody;
}

export interface RecordingDetail extends RecordingSummary {
  request: RecordedRequest;
  response: RecordedResponse | null;
  replays: ReplaySummary[];
}

export type ReplayErrorKind = "timeout" | "connection" | "unknown";

export interface ReplayError {
  kind: ReplayErrorKind;
  message: string;
}

export interface ReplaySummary {
  id: string;
  recordingId: string;
  targetUrl: string;
  startedAt: string;
  durationMs: number | null;
  statusCode: number | null;
  error: ReplayError | null;
  comparison: ComparisonSummary | null;
}

/** A replay plus the request it replayed, for cross-recording lists. */
export interface ReplayListItem extends ReplaySummary {
  method: string;
  url: string;
}

export interface ReplayDetail extends Omit<ReplaySummary, "comparison"> {
  recording: RecordingSummary;
  /** Headers that were actually sent (sensitive values redacted). */
  requestHeaders: HeaderMap;
  response: { headers: HeaderMap; body: CapturedBody } | null;
  comparison: Comparison | null;
  /** Notes about this replay, only returned by the replay call itself. */
  warnings?: string[];
}

export type DiffKind = "added" | "removed" | "changed";
export type JsonPath = Array<string | number>;

export interface JsonChange {
  path: JsonPath;
  kind: DiffKind;
  before?: unknown;
  after?: unknown;
}

export interface HeaderChange {
  name: string;
  kind: DiffKind;
  before?: string;
  after?: string;
  /**
   * Headers that normally differ between runs (Date, ETag, connection headers...).
   * They are still reported, but do not make the comparison "different".
   */
  volatile: boolean;
}

export type TextDiffLine =
  { kind: "same" | "added" | "removed"; text: string } | { kind: "skip"; count: number };

export type BodyComparisonKind = "json" | "text" | "empty" | "not_comparable";

export interface BodyComparison {
  kind: BodyComparisonKind;
  /** Why the bodies could not be compared (truncated, binary...). */
  reason: string | null;
  /** Individual changes (capped; the counts below are always complete). */
  changes: JsonChange[];
  changesTruncated: boolean;
  textDiff: TextDiffLine[] | null;
  added: number;
  removed: number;
  changed: number;
}

export interface TimingComparison {
  originalMs: number | null;
  replayMs: number | null;
  deltaMs: number | null;
  /** replay / original; > 1 means the replay was slower. */
  ratio: number | null;
}

export interface Comparison {
  identical: boolean;
  status: { original: number | null; replay: number | null; changed: boolean };
  body: BodyComparison;
  headers: HeaderChange[];
  timing: TimingComparison;
}

export interface ComparisonSummary {
  identical: boolean;
  statusChanged: boolean;
  bodyKind: BodyComparisonKind;
  bodyChanges: number;
  /** Header changes that are not volatile. */
  headerChanges: number;
  deltaMs: number | null;
}

export interface ActivityBucket {
  /** ISO-8601 start of the bucket. */
  start: string;
  requests: number;
  errors: number;
}

export interface Stats {
  totalRecordings: number;
  totalReplays: number;
  successful: number;
  failed: number;
  averageDurationMs: number | null;
  activity: ActivityBucket[];
  recent: RecordingSummary[];
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export type RedactionRuleKind = "header" | "field" | "pattern";

export interface RedactionRule {
  id: string;
  kind: RedactionRuleKind;
  pattern: string;
  createdAt: string;
}

export interface ReplayPolicyInfo {
  allowedHosts: string[];
  defaultTargetUrl: string | null;
  defaultTimeoutMs: number;
  maxTimeoutMs: number;
  maxResponseBytes: number;
}

export interface Settings {
  replay: ReplayPolicyInfo;
  redaction: {
    defaultHeaders: string[];
    defaultFields: string[];
    defaultPatterns: string[];
    customRules: RedactionRule[];
  };
  database: { path: string };
}

export interface ReplayRequest {
  /** Base URL to send the request to; defaults to the recorded origin. */
  targetUrl?: string;
  /** Extra or replacement headers, e.g. a fresh Authorization token. */
  headers?: Record<string, string>;
  /** Replacement request body. */
  body?: string;
  timeoutMs?: number;
  /** Required for methods other than GET, HEAD and OPTIONS. */
  confirm?: boolean;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export type RecordingSort = "timestamp" | "duration";

/**
 * Status filter for the request history: a status class ("2xx"...), an exact
 * code ("404"), "failed" (status >= 400 or no response) or "incomplete".
 */
export const STATUS_FILTER_PATTERN = /^([1-5]xx|[1-5]\d\d|failed|incomplete)$/;
export type SortOrder = "asc" | "desc";
