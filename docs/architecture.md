# Architecture

## Packages

| Package                | Depends on                   | Role                                                                   |
| ---------------------- | ---------------------------- | ---------------------------------------------------------------------- |
| `@traceback/shared`    | nothing                      | API payload types and constants (`REDACTED`, `REPLAY_HEADER`, methods) |
| `@traceback/core`      | shared                       | Middleware, SQLite store, redaction, replay engine, comparison engine  |
| `@traceback/server`    | core, shared                 | Express API, auth, validation, CLI, serves the dashboard               |
| `@traceback/dashboard` | shared (types and constants) | React single-page app                                                  |
| `@traceback/demo-api`  | core                         | Example instrumented app                                               |

`core` contains no HTTP-server concerns, so it can be embedded or tested on its own. `server` is a thin layer that
validates input, applies policy from configuration and maps errors to HTTP.

## Recording path

1. **Observe, don't consume.** The middleware wraps `req.emit` to copy `data` chunks into a bounded buffer as the
   app's own body parser reads the stream. It never attaches its own `data` listener, so the stream's flow and
   back-pressure are unchanged. If a parser already consumed the body before the middleware ran, it falls back to
   serialising `req.body`.
2. **Mirror the response.** `res.write` and `res.end` are wrapped to copy chunks into a second bounded buffer and
   then call the originals with the same arguments.
3. **Finish once.** On `finish` (complete) or `close` (client went away), the middleware builds one record:
   timestamps from `performance.now()`, headers lower-cased, bodies decoded as strict UTF-8 (binary becomes
   `omitted`, and over-limit bodies are cut at a character boundary and flagged `truncated`).
4. **Redact.** Headers, query, URL and bodies pass through the `Redactor` before leaving the request's scope.
5. **Write in batches.** Records are queued and written in a single transaction on the next `setImmediate`, after
   the response has been sent. Storage errors go to `onError` and never affect the app.

Custom redaction rules live in the database. A small cache re-reads them at most every `rulesRefreshMs` and keeps
the previous rules if reading fails.

## Storage

SQLite via better-sqlite3 and Drizzle ORM, with migrations in `packages/core/drizzle`, applied on open.

| Table                | Contents                                                                                 |
| -------------------- | ---------------------------------------------------------------------------------------- |
| `recordings`         | One row per exchange: method, URL, path, origin, start time, duration, status, completed |
| `recorded_requests`  | Query, headers, body metadata (1:1 with recordings)                                      |
| `recorded_responses` | Status, headers, body metadata (1:1; absent when no response was sent)                   |
| `replays`            | Each replay: target, timing, status or error, headers sent, response                     |
| `comparisons`        | Summary columns plus the full comparison JSON (1:1 with replays)                         |
| `redaction_rules`    | Custom rules                                                                             |

Foreign keys cascade, so deleting a recording removes its replays and comparisons. The connection uses WAL
journaling, `synchronous=NORMAL` and a 5 s busy timeout so the instrumented app and the server can share one file.
Indexes cover start time, method, status and duration (history filters) and the replay's recording ID.

## Replay path

```mermaid
sequenceDiagram
    participant UI as Dashboard
    participant API as Server
    participant DB as SQLite
    participant T as Target
    UI->>API: POST /recordings/:id/replay {confirm, headers…}
    API->>API: validate (Zod), concurrency limit
    API->>DB: load recording
    API->>API: confirm unsafe method? resolve target, allowlist, loop guard, timeout
    API->>API: rebuild headers (drop hop-by-hop + redacted, apply overrides, add x-traceback-replay)
    API->>T: fetch with AbortSignal.timeout, redirect: manual
    T-->>API: response (read up to the size limit)
    API->>API: redact, compare with original
    API->>DB: insert replay + comparison (one transaction)
    API-->>UI: 201 ReplayDetail (+ warnings)
```

## Comparison

- **JSON**: both bodies are parsed. Objects are walked over the union of their keys in sorted order, so key order
  never matters. Arrays are walked by index. A difference in type, or a primitive difference, is one `changed`
  entry. The output is capped at 500 entries; counts are exact.
- **Text**: common prefix and suffix are trimmed, then a longest-common-subsequence table is computed for the middle
  (bounded at 2 million cells, beyond which the result is "differs, too large to diff"). Unchanged runs are
  collapsed with three lines of context.
- **Headers**: a full diff in which volatile headers are flagged. Only non-volatile changes affect `identical`.
- Truncated or omitted bodies are `not_comparable`, which makes `identical` false.

## Dashboard

A Vite-built React app using React Router. In production the server serves it from `apps/dashboard/dist` with a
single-page fallback. In development, Vite on port 5173 proxies `/api` to the server. The token arrives in the URL
fragment (never sent to the server in a request line), is moved to `sessionStorage` (or `localStorage` when
"remember" is ticked) and removed from the address bar. Any `401` signs the user out.
