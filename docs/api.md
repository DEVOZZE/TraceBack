# TraceBack API

Base URL: `http://127.0.0.1:4319/api` (default). Request and response bodies are JSON.
TypeScript definitions for every payload are in [`packages/shared/src/index.ts`](../packages/shared/src/index.ts).

## Authentication

Every endpoint except `GET /api/health` requires:

```
Authorization: Bearer <TRACEBACK_TOKEN>
```

Missing or wrong tokens get `401 unauthorized` with a `WWW-Authenticate: Bearer` header. Requests whose `Host`
header is not `localhost`, `127.0.0.1`, `::1`, the bind address or a name in `TRACEBACK_ALLOWED_HOSTS` get
`403 host_not_allowed`.

## Errors

```json
{
  "error": {
    "code": "validation_error",
    "message": "The request is invalid.",
    "details": [{ "path": "pageSize", "message": "Too big: expected number to be <=200" }]
  }
}
```

| Status | Code                    | When                                                                       |
| ------ | ----------------------- | -------------------------------------------------------------------------- |
| 400    | `validation_error`      | A parameter or body field failed validation (`details` lists each problem) |
| 400    | `invalid_json`          | The body is not valid JSON                                                 |
| 400    | `invalid_filter`        | Unknown status filter                                                      |
| 400    | `invalid_pattern`       | Redaction rule is not a valid name or regular expression                   |
| 400    | `invalid_target_url`    | Replay target is not an absolute http(s) URL, or contains credentials      |
| 400    | `invalid_timeout`       | Replay timeout outside 1..`TRACEBACK_REPLAY_MAX_TIMEOUT_MS`                |
| 400    | `body_not_allowed`      | A body was supplied for a GET or HEAD replay                               |
| 400    | `no_target`             | The recording has no origin and no target was given                        |
| 400    | `replay_loop`           | The target is the TraceBack server itself                                  |
| 401    | `unauthorized`          | Missing or invalid token                                                   |
| 403    | `host_not_allowed`      | Unexpected `Host` header                                                   |
| 403    | `target_not_allowed`    | Replay target host is not on the allowlist                                 |
| 404    | `not_found`             | Unknown route, recording, replay or rule                                   |
| 409    | `confirmation_required` | Replaying a state-changing method without `"confirm": true`                |
| 413    | `payload_too_large`     | Body over 2 MiB                                                            |
| 422    | `body_unavailable`      | The recorded body was truncated or binary and no replacement was given     |
| 429    | `too_many_replays`      | Four replays are already running                                           |
| 500    | `internal_error`        | Unexpected failure (details are logged on the server, not returned)        |

## Endpoints

### `GET /api/health`

`200 {"status":"ok"}`. No token needed.

### `GET /api/stats`

| Query   | Default |                                               |
| ------- | ------- | --------------------------------------------- |
| `hours` | 24      | 1–720; number of hourly buckets in `activity` |

Returns `Stats`: `totalRecordings`, `totalReplays`, `successful` (status < 400), `failed` (status ≥ 400 or no
response), `averageDurationMs`, `activity[]` (`start`, `requests`, `errors`) and `recent[]` (8 latest recordings).

### `GET /api/recordings`

| Query      | Default     |                                                                    |
| ---------- | ----------- | ------------------------------------------------------------------ |
| `search`   |             | Case-insensitive substring of the URL                              |
| `method`   |             | `GET`, `POST`, … (case-insensitive)                                |
| `status`   |             | `2xx`…`5xx`, an exact code such as `404`, `failed` or `incomplete` |
| `sort`     | `timestamp` | or `duration`                                                      |
| `order`    | `desc`      | or `asc`                                                           |
| `page`     | 1           |                                                                    |
| `pageSize` | 50          | max 200                                                            |

Returns `Page<RecordingSummary>`: `{ items, total, page, pageSize }`. Each summary has `id`, `method`, `url`,
`path`, `targetOrigin`, `statusCode` (null if no response), `durationMs`, `startedAt` (ISO 8601), `completed` and
`replayCount`.

### `GET /api/recordings/:id`

`RecordingDetail`: the summary plus `request` (`query`, `headers`, `body`), `response` (`statusCode`, `headers`,
`body`, or null) and `replays[]`.

Bodies are `CapturedBody` objects:

```json
{
  "content": "{\"id\":1}",
  "encoding": "utf8",
  "size": 8,
  "truncated": false,
  "contentType": "application/json"
}
```

`encoding` is `utf8`, `none` (empty) or `omitted` (binary; `content` is null). `size` is the original size in bytes;
when `truncated` is true, `content` holds only the first `TRACEBACK_MAX_BODY_BYTES`.

### `DELETE /api/recordings/:id`

`204`. Also deletes the recording's replays and comparisons.

### `DELETE /api/recordings`

Body must be `{"confirm": true}`. Returns `{"deleted": <count>}`.

### `POST /api/recordings/:id/replay`

```json
{
  "targetUrl": "http://localhost:3001/v2",
  "headers": { "Authorization": "Bearer <fresh token>" },
  "body": "{\"name\":\"changed\"}",
  "timeoutMs": 5000,
  "confirm": true
}
```

All fields are optional. Unknown fields are rejected.

| Field       | Notes                                                                                                                                        |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `targetUrl` | Base URL; the recorded path and query are appended (a path prefix is kept). Defaults to `TRACEBACK_REPLAY_TARGET`, then the recorded origin. |
| `headers`   | Up to 50 overrides; values may not contain line breaks. Stored redacted.                                                                     |
| `body`      | Raw body string (max 1 MiB). Not allowed for GET/HEAD.                                                                                       |
| `timeoutMs` | Defaults to `TRACEBACK_REPLAY_TIMEOUT_MS`                                                                                                    |
| `confirm`   | Required (`true`) for methods other than GET, HEAD and OPTIONS                                                                               |

Returns `201` with a `ReplayDetail`. Network failures still return `201`: the replay is stored with
`statusCode: null` and `error: { kind: "timeout" | "connection" | "unknown", message }`. When something was not sent
as recorded (redacted headers dropped, redacted body values sent as `[REDACTED]`), `warnings[]` explains it. Warnings
are only included in this response, not stored.

### `GET /api/replays`

`page`, `pageSize` (max 200). Returns `Page<ReplayListItem>`, newest first. Each item includes the recording's
`method` and `url`, plus a `comparison` summary (`identical`, `statusChanged`, `bodyKind`, `bodyChanges`,
`headerChanges`, `deltaMs`) or null.

### `GET /api/replays/:id`

`ReplayDetail`: `recording` (summary), `targetUrl`, `requestHeaders` (as sent, redacted), `response` (`headers`,
`body` or null), `error` and the full `comparison`:

```json
{
  "identical": false,
  "status": { "original": 200, "replay": 200, "changed": false },
  "body": {
    "kind": "json",
    "reason": null,
    "changes": [{ "path": ["user", "name"], "kind": "changed", "before": "Alex", "after": "Sam" }],
    "changesTruncated": false,
    "textDiff": null,
    "added": 0,
    "removed": 0,
    "changed": 1
  },
  "headers": [{ "name": "date", "kind": "changed", "before": "…", "after": "…", "volatile": true }],
  "timing": { "originalMs": 12.4, "replayMs": 15.1, "deltaMs": 2.7, "ratio": 1.218 }
}
```

`body.kind` is `json`, `text` (with `textDiff` lines of kind `same`, `added`, `removed` or `skip`), `empty` or
`not_comparable` (with a `reason`). At most 500 JSON changes are listed; the counts are always exact.

### `GET /api/settings`

Built-in redaction rules, custom rules, the effective replay policy and the database path.

### `POST /api/settings/redaction-rules`

```json
{ "kind": "field", "pattern": "ssn_number" }
```

`kind` is `header` (exact name), `field` (name fragment, normalised so `ssnNumber` and `ssn-number` match) or
`pattern` (regular expression, `/source/flags` or plain source, max 500 characters). Returns `201` with the rule.
Rules apply to recordings made after they are added.

### `DELETE /api/settings/redaction-rules/:id`

`204`.
