import { sql } from "drizzle-orm";
import { index, integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * One captured HTTP exchange. Request and response details live in their own
 * tables so list queries only touch this narrow table.
 */
export const recordings = sqliteTable(
  "recordings",
  {
    id: text("id").primaryKey(),
    method: text("method").notNull(),
    /** Path + query string, sensitive values redacted. */
    url: text("url").notNull(),
    path: text("path").notNull(),
    targetOrigin: text("target_origin"),
    /** Epoch milliseconds. */
    startedAt: integer("started_at").notNull(),
    durationMs: real("duration_ms"),
    statusCode: integer("status_code"),
    completed: integer("completed", { mode: "boolean" }).notNull(),
  },
  (t) => [
    index("recordings_started_at_idx").on(t.startedAt),
    index("recordings_method_idx").on(t.method),
    index("recordings_status_idx").on(t.statusCode),
    index("recordings_duration_idx").on(t.durationMs),
  ],
);

const bodyColumns = {
  body: text("body"),
  bodyEncoding: text("body_encoding", { enum: ["utf8", "omitted", "none"] }).notNull(),
  bodySize: integer("body_size").notNull(),
  bodyTruncated: integer("body_truncated", { mode: "boolean" }).notNull(),
  contentType: text("content_type"),
};

export const recordedRequests = sqliteTable("recorded_requests", {
  recordingId: text("recording_id")
    .primaryKey()
    .references(() => recordings.id, { onDelete: "cascade" }),
  queryJson: text("query_json").notNull(),
  headersJson: text("headers_json").notNull(),
  ...bodyColumns,
});

export const recordedResponses = sqliteTable("recorded_responses", {
  recordingId: text("recording_id")
    .primaryKey()
    .references(() => recordings.id, { onDelete: "cascade" }),
  statusCode: integer("status_code").notNull(),
  headersJson: text("headers_json").notNull(),
  ...bodyColumns,
});

/** One replay of a recording against some target. */
export const replays = sqliteTable(
  "replays",
  {
    id: text("id").primaryKey(),
    recordingId: text("recording_id")
      .notNull()
      .references(() => recordings.id, { onDelete: "cascade" }),
    targetUrl: text("target_url").notNull(),
    startedAt: integer("started_at").notNull(),
    durationMs: real("duration_ms"),
    statusCode: integer("status_code"),
    errorKind: text("error_kind", { enum: ["timeout", "connection", "unknown"] }),
    errorMessage: text("error_message"),
    requestHeadersJson: text("request_headers_json").notNull(),
    responseHeadersJson: text("response_headers_json"),
    body: text("body"),
    bodyEncoding: text("body_encoding", { enum: ["utf8", "omitted", "none"] }),
    bodySize: integer("body_size"),
    bodyTruncated: integer("body_truncated", { mode: "boolean" }),
    contentType: text("content_type"),
  },
  (t) => [
    index("replays_recording_idx").on(t.recordingId),
    index("replays_started_at_idx").on(t.startedAt),
  ],
);

/** The result of comparing a replay with its original response. */
export const comparisons = sqliteTable("comparisons", {
  replayId: text("replay_id")
    .primaryKey()
    .references(() => replays.id, { onDelete: "cascade" }),
  identical: integer("identical", { mode: "boolean" }).notNull(),
  statusChanged: integer("status_changed", { mode: "boolean" }).notNull(),
  bodyKind: text("body_kind", { enum: ["json", "text", "empty", "not_comparable"] }).notNull(),
  addedCount: integer("added_count").notNull(),
  removedCount: integer("removed_count").notNull(),
  changedCount: integer("changed_count").notNull(),
  headerChangeCount: integer("header_change_count").notNull(),
  durationDeltaMs: real("duration_delta_ms"),
  /** The full Comparison object as JSON. */
  resultJson: text("result_json").notNull(),
});

/** Redaction rules added from the dashboard (the defaults live in code). */
export const redactionRules = sqliteTable("redaction_rules", {
  id: text("id").primaryKey(),
  kind: text("kind", { enum: ["header", "field", "pattern"] }).notNull(),
  pattern: text("pattern").notNull(),
  createdAt: integer("created_at")
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});
