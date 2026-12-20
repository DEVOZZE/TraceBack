import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { and, asc, desc, eq, gte, lt, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type {
  ActivityBucket,
  CapturedBody,
  Comparison,
  ComparisonSummary,
  HeaderMap,
  Page,
  QueryMap,
  RecordedRequest,
  RecordedResponse,
  RecordingDetail,
  RecordingSort,
  RecordingSummary,
  RedactionRule,
  RedactionRuleKind,
  ReplayDetail,
  ReplayError,
  ReplayListItem,
  ReplaySummary,
  SortOrder,
  Stats,
} from "@traceback/shared";
import { STATUS_FILTER_PATTERN } from "@traceback/shared";
import { TracebackError } from "../util/errors.js";
import { openDatabase } from "./connection.js";
import type { OpenedDatabase, TracebackDatabase } from "./connection.js";
import {
  comparisons,
  recordedRequests,
  recordedResponses,
  recordings,
  redactionRules,
  replays,
} from "./schema.js";

export interface NewRecording {
  id: string;
  method: string;
  url: string;
  path: string;
  targetOrigin: string | null;
  startedAt: number;
  durationMs: number | null;
  completed: boolean;
  request: RecordedRequest;
  response: RecordedResponse | null;
}

export interface NewReplay {
  id: string;
  recordingId: string;
  targetUrl: string;
  startedAt: number;
  durationMs: number | null;
  statusCode: number | null;
  error: ReplayError | null;
  requestHeaders: HeaderMap;
  response: { headers: HeaderMap; body: CapturedBody } | null;
  comparison: Comparison | null;
}

export interface RecordingFilters {
  /** Case-insensitive substring of the URL (path + query). */
  search?: string;
  method?: string;
  /** See STATUS_FILTER_PATTERN. */
  status?: string;
  sort?: RecordingSort;
  order?: SortOrder;
  page?: number;
  pageSize?: number;
}

export const MAX_PAGE_SIZE = 200;
const HOUR_MS = 3_600_000;

/**
 * Replays per recording. Written with explicit table names: Drizzle renders
 * columns of the outer table unqualified inside `sql`, and an unqualified
 * "id" would resolve to replays.id within the subquery.
 */
const replayCount = sql<number>`(select count(*) from "replays" as "r" where "r"."recording_id" = "recordings"."id")`;

function parseJson<T>(text: string | null, fallback: T): T {
  if (text === null) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function statusCondition(status: string): SQL | undefined {
  if (!STATUS_FILTER_PATTERN.test(status)) {
    throw new TracebackError("invalid_filter", `Unknown status filter "${status}".`);
  }
  if (status === "incomplete") return eq(recordings.completed, false);
  if (status === "failed") {
    return or(gte(recordings.statusCode, 400), eq(recordings.completed, false));
  }
  if (status.endsWith("xx")) {
    const base = Number(status[0]) * 100;
    return and(gte(recordings.statusCode, base), lt(recordings.statusCode, base + 100));
  }
  return eq(recordings.statusCode, Number(status));
}

type RecordingRow = typeof recordings.$inferSelect & { replayCount: number };

function toSummary(row: RecordingRow): RecordingSummary {
  return {
    id: row.id,
    method: row.method,
    url: row.url,
    path: row.path,
    targetOrigin: row.targetOrigin,
    statusCode: row.statusCode,
    durationMs: row.durationMs,
    startedAt: new Date(row.startedAt).toISOString(),
    completed: row.completed,
    replayCount: Number(row.replayCount),
  };
}

function toBody(row: {
  body: string | null;
  bodyEncoding: "utf8" | "omitted" | "none" | null;
  bodySize: number | null;
  bodyTruncated: boolean | null;
  contentType: string | null;
}): CapturedBody {
  return {
    content: row.body,
    encoding: row.bodyEncoding ?? "none",
    size: row.bodySize ?? 0,
    truncated: row.bodyTruncated ?? false,
    contentType: row.contentType,
  };
}

function bodyColumns(body: CapturedBody) {
  return {
    body: body.content,
    bodyEncoding: body.encoding,
    bodySize: body.size,
    bodyTruncated: body.truncated,
    contentType: body.contentType,
  };
}

type ReplayRow = typeof replays.$inferSelect;
type ComparisonRow = typeof comparisons.$inferSelect;

function toComparisonSummary(row: ComparisonRow | null): ComparisonSummary | null {
  if (!row) return null;
  return {
    identical: row.identical,
    statusChanged: row.statusChanged,
    bodyKind: row.bodyKind,
    bodyChanges: row.addedCount + row.removedCount + row.changedCount,
    headerChanges: row.headerChangeCount,
    deltaMs: row.durationDeltaMs,
  };
}

function toReplaySummary(row: ReplayRow, comparison: ComparisonRow | null): ReplaySummary {
  return {
    id: row.id,
    recordingId: row.recordingId,
    targetUrl: row.targetUrl,
    startedAt: new Date(row.startedAt).toISOString(),
    durationMs: row.durationMs,
    statusCode: row.statusCode,
    error: row.errorKind !== null ? { kind: row.errorKind, message: row.errorMessage ?? "" } : null,
    comparison: toComparisonSummary(comparison),
  };
}

/**
 * All persistence for TraceBack. Every multi-row write runs in a transaction,
 * so a recording or replay is either stored completely or not at all.
 */
export class TracebackStore {
  readonly path: string;
  private readonly opened: OpenedDatabase;
  private closed = false;

  constructor(path: string) {
    this.path = path === ":memory:" ? path : resolve(path);
    this.opened = openDatabase(this.path);
  }

  private get db(): TracebackDatabase {
    return this.opened.db;
  }

  private count(table: typeof recordings | typeof replays, where?: SQL): number {
    const row = this.db
      .select({ n: sql<number>`count(*)` })
      .from(table)
      .where(where)
      .get();
    return Number(row?.n ?? 0);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.opened.sqlite.close();
  }

  // ---------------------------------------------------------------- recordings

  insertRecordings(items: NewRecording[]): void {
    if (items.length === 0) return;
    this.db.transaction((tx) => {
      for (const r of items) {
        tx.insert(recordings)
          .values({
            id: r.id,
            method: r.method,
            url: r.url,
            path: r.path,
            targetOrigin: r.targetOrigin,
            startedAt: r.startedAt,
            durationMs: r.durationMs,
            statusCode: r.response?.statusCode ?? null,
            completed: r.completed,
          })
          .run();
        tx.insert(recordedRequests)
          .values({
            recordingId: r.id,
            queryJson: JSON.stringify(r.request.query),
            headersJson: JSON.stringify(r.request.headers),
            ...bodyColumns(r.request.body),
          })
          .run();
        if (r.response) {
          tx.insert(recordedResponses)
            .values({
              recordingId: r.id,
              statusCode: r.response.statusCode,
              headersJson: JSON.stringify(r.response.headers),
              ...bodyColumns(r.response.body),
            })
            .run();
        }
      }
    });
  }

  listRecordings(filters: RecordingFilters = {}): Page<RecordingSummary> {
    const page = Math.max(1, Math.floor(filters.page ?? 1));
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(filters.pageSize ?? 50)));
    const conditions: SQL[] = [];
    if (filters.search) {
      conditions.push(sql`${recordings.url} LIKE ${`%${escapeLike(filters.search)}%`} ESCAPE '\\'`);
    }
    if (filters.method) conditions.push(eq(recordings.method, filters.method.toUpperCase()));
    if (filters.status) {
      const condition = statusCondition(filters.status);
      if (condition) conditions.push(condition);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const direction = filters.order === "asc" ? asc : desc;
    const sortColumn = filters.sort === "duration" ? recordings.durationMs : recordings.startedAt;

    const rows = this.db
      .select({ ...getRecordingColumns(), replayCount })
      .from(recordings)
      .where(where)
      .orderBy(direction(sortColumn), direction(recordings.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .all();
    const total = this.count(recordings, where);
    return { items: rows.map(toSummary), total, page, pageSize };
  }

  getRecording(id: string): RecordingDetail | null {
    const row = this.db
      .select({ ...getRecordingColumns(), replayCount })
      .from(recordings)
      .where(eq(recordings.id, id))
      .get();
    if (!row) return null;
    const request = this.db
      .select()
      .from(recordedRequests)
      .where(eq(recordedRequests.recordingId, id))
      .get();
    const response = this.db
      .select()
      .from(recordedResponses)
      .where(eq(recordedResponses.recordingId, id))
      .get();
    return {
      ...toSummary(row),
      request: {
        query: parseJson<QueryMap>(request?.queryJson ?? null, {}),
        headers: parseJson<HeaderMap>(request?.headersJson ?? null, {}),
        body: request
          ? toBody(request)
          : { content: null, encoding: "none", size: 0, truncated: false, contentType: null },
      },
      response: response
        ? {
            statusCode: response.statusCode,
            headers: parseJson<HeaderMap>(response.headersJson, {}),
            body: toBody(response),
          }
        : null,
      replays: this.replaysFor(id),
    };
  }

  deleteRecording(id: string): boolean {
    return this.db.delete(recordings).where(eq(recordings.id, id)).run().changes > 0;
  }

  clearRecordings(): number {
    return this.db.delete(recordings).run().changes;
  }

  // ---------------------------------------------------------------- replays

  insertReplay(replay: NewReplay): void {
    this.db.transaction((tx) => {
      tx.insert(replays)
        .values({
          id: replay.id,
          recordingId: replay.recordingId,
          targetUrl: replay.targetUrl,
          startedAt: replay.startedAt,
          durationMs: replay.durationMs,
          statusCode: replay.statusCode,
          errorKind: replay.error?.kind ?? null,
          errorMessage: replay.error?.message ?? null,
          requestHeadersJson: JSON.stringify(replay.requestHeaders),
          responseHeadersJson: replay.response ? JSON.stringify(replay.response.headers) : null,
          ...(replay.response
            ? bodyColumns(replay.response.body)
            : {
                body: null,
                bodyEncoding: null,
                bodySize: null,
                bodyTruncated: null,
                contentType: null,
              }),
        })
        .run();
      const c = replay.comparison;
      if (c) {
        tx.insert(comparisons)
          .values({
            replayId: replay.id,
            identical: c.identical,
            statusChanged: c.status.changed,
            bodyKind: c.body.kind,
            addedCount: c.body.added,
            removedCount: c.body.removed,
            changedCount: c.body.changed,
            headerChangeCount: c.headers.filter((h) => !h.volatile).length,
            durationDeltaMs: c.timing.deltaMs,
            resultJson: JSON.stringify(c),
          })
          .run();
      }
    });
  }

  private replaysFor(recordingId: string): ReplaySummary[] {
    return this.db
      .select()
      .from(replays)
      .leftJoin(comparisons, eq(comparisons.replayId, replays.id))
      .where(eq(replays.recordingId, recordingId))
      .orderBy(desc(replays.startedAt))
      .all()
      .map((r) => toReplaySummary(r.replays, r.comparisons));
  }

  listReplays(options: { page?: number; pageSize?: number } = {}): Page<ReplayListItem> {
    const page = Math.max(1, Math.floor(options.page ?? 1));
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(options.pageSize ?? 50)));
    const rows = this.db
      .select()
      .from(replays)
      .innerJoin(recordings, eq(recordings.id, replays.recordingId))
      .leftJoin(comparisons, eq(comparisons.replayId, replays.id))
      .orderBy(desc(replays.startedAt), desc(replays.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .all();
    return {
      items: rows.map((r) => ({
        ...toReplaySummary(r.replays, r.comparisons),
        method: r.recordings.method,
        url: r.recordings.url,
      })),
      total: this.count(replays),
      page,
      pageSize,
    };
  }

  getReplay(id: string): ReplayDetail | null {
    const row = this.db
      .select()
      .from(replays)
      .leftJoin(comparisons, eq(comparisons.replayId, replays.id))
      .where(eq(replays.id, id))
      .get();
    if (!row) return null;
    const recording = this.db
      .select({ ...getRecordingColumns(), replayCount })
      .from(recordings)
      .where(eq(recordings.id, row.replays.recordingId))
      .get();
    if (!recording) return null;
    const r = row.replays;
    const { comparison: _summary, ...summary } = toReplaySummary(r, row.comparisons);
    return {
      ...summary,
      recording: toSummary(recording),
      requestHeaders: parseJson<HeaderMap>(r.requestHeadersJson, {}),
      response:
        r.responseHeadersJson !== null
          ? { headers: parseJson<HeaderMap>(r.responseHeadersJson, {}), body: toBody(r) }
          : null,
      comparison: row.comparisons
        ? parseJson<Comparison | null>(row.comparisons.resultJson, null)
        : null,
    };
  }

  // ---------------------------------------------------------------- stats

  stats(options: { hours?: number; now?: number } = {}): Stats {
    const hours = Math.min(24 * 30, Math.max(1, Math.floor(options.hours ?? 24)));
    const now = options.now ?? Date.now();
    const firstBucket = Math.floor(now / HOUR_MS) - hours + 1;
    const failedExpr = sql<number>`sum(case when ${recordings.completed} = 0 or ${recordings.statusCode} >= 400 then 1 else 0 end)`;

    const totals = this.db
      .select({
        total: sql<number>`count(*)`,
        failed: failedExpr,
        avg: sql<number | null>`avg(${recordings.durationMs})`,
      })
      .from(recordings)
      .get();
    const buckets = this.db
      .select({
        bucket: sql<number>`cast(${recordings.startedAt} / ${HOUR_MS} as integer)`,
        requests: sql<number>`count(*)`,
        errors: failedExpr,
      })
      .from(recordings)
      .where(gte(recordings.startedAt, firstBucket * HOUR_MS))
      .groupBy(sql`1`)
      .all();
    const byBucket = new Map(buckets.map((b) => [Number(b.bucket), b]));
    const activity: ActivityBucket[] = [];
    for (let i = 0; i < hours; i++) {
      const bucket = firstBucket + i;
      const hit = byBucket.get(bucket);
      activity.push({
        start: new Date(bucket * HOUR_MS).toISOString(),
        requests: Number(hit?.requests ?? 0),
        errors: Number(hit?.errors ?? 0),
      });
    }
    const total = Number(totals?.total ?? 0);
    const failed = Number(totals?.failed ?? 0);
    return {
      totalRecordings: total,
      totalReplays: this.count(replays),
      successful: total - failed,
      failed,
      averageDurationMs: totals?.avg ?? null,
      activity,
      recent: this.listRecordings({ pageSize: 8 }).items,
    };
  }

  // ---------------------------------------------------------------- redaction rules

  listRedactionRules(): RedactionRule[] {
    return this.db
      .select()
      .from(redactionRules)
      .orderBy(asc(redactionRules.createdAt), asc(redactionRules.id))
      .all()
      .map((r) => ({
        id: r.id,
        kind: r.kind,
        pattern: r.pattern,
        createdAt: new Date(r.createdAt).toISOString(),
      }));
  }

  addRedactionRule(kind: RedactionRuleKind, pattern: string): RedactionRule {
    const rule = { id: randomUUID(), kind, pattern, createdAt: Date.now() };
    this.db.insert(redactionRules).values(rule).run();
    return { ...rule, createdAt: new Date(rule.createdAt).toISOString() };
  }

  deleteRedactionRule(id: string): boolean {
    return this.db.delete(redactionRules).where(eq(redactionRules.id, id)).run().changes > 0;
  }
}

function getRecordingColumns() {
  return {
    id: recordings.id,
    method: recordings.method,
    url: recordings.url,
    path: recordings.path,
    targetOrigin: recordings.targetOrigin,
    startedAt: recordings.startedAt,
    durationMs: recordings.durationMs,
    statusCode: recordings.statusCode,
    completed: recordings.completed,
  };
}
