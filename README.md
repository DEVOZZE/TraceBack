# TraceBack

**Record real HTTP traffic from an Express app, inspect it, replay it on demand and see exactly what changed.**

TraceBack is a local debugging tool. A small middleware records each request and response (with secrets redacted before anything touches disk) into SQLite. A dashboard lets you browse that history, replay a request against the same or a different server, and compare the new response with the original: status, JSON fields, headers and timing.

![Overview of recorded traffic](docs/screenshots/overview.png)

## Contents

1. [Why TraceBack](#1-why-traceback)
2. [Features](#2-features)
3. [How it works](#3-how-it-works)
4. [Tech stack](#4-tech-stack)
5. [Project structure](#5-project-structure)
6. [Requirements](#6-requirements)
7. [Quick start](#7-quick-start)
8. [Recording an Express app](#8-recording-an-express-app)
9. [Using the dashboard](#9-using-the-dashboard)
10. [Replaying requests](#10-replaying-requests)
11. [Comparing responses](#11-comparing-responses)
12. [Configuration](#12-configuration)
13. [API reference](#13-api-reference)
14. [Security](#14-security)
15. [Testing and development](#15-testing-and-development)
16. [Docker](#16-docker)
17. [Limitations and future work](#17-limitations-and-future-work)

## 1. Why TraceBack

Bugs that appear "only with that one request" are hard to reproduce. Logs rarely contain the full body, and rebuilding the request by hand is slow and error-prone. TraceBack keeps the exact request that happened, lets you send it again after a code change, and shows the difference, so you can answer "did my fix change the response, and how?" in seconds.

## 2. Features

- **Recording middleware** for Express 5 (the peer range also allows Express 4, but only Express 5 is tested): method, URL, path, query, request and response headers and bodies, status code, timestamp, duration and a unique ID. It does not change how your app reads the request or what it sends.
- **Redaction before storage**: Authorization, cookies, API keys, passwords, access and refresh tokens, secrets, bearer tokens, JWTs and credentials in URLs are replaced with `[REDACTED]` before being written. You can add your own header, field and regex rules.
- **SQLite persistence** with Drizzle ORM and versioned migrations. Writes are batched in transactions after the response has been sent.
- **Request history** with search, method and status filters, sorting by time or duration and pagination.
- **Request detail** view with query parameters, headers and a collapsible JSON viewer.
- **Explicit replay** with a target URL override, header and body overrides, timeouts and confirmation for state-changing methods. Each replay is stored separately.
- **Response comparison**: status, structural JSON diff (added, removed and changed fields with their paths, key order ignored), line diff for text, header diff and timing.
- **Token-protected API and dashboard**, bound to `127.0.0.1` by default.
- **Demo API** with deliberately stateful and non-deterministic endpoints to try everything out.

| Request history                                  | Replay comparison                                               |
| ------------------------------------------------ | --------------------------------------------------------------- |
| ![Request history](docs/screenshots/history.png) | ![JSON diff of a replay](docs/screenshots/replay-json-diff.png) |

## 3. How it works

```mermaid
flowchart LR
    client([HTTP client]) --> app

    subgraph app [Your Express app]
        mw["traceback() middleware<br/>capture + redact"] --> routes[Your routes]
    end

    mw -- "batched writes<br/>after response" --> db[(SQLite<br/>traceback.db)]

    subgraph server [TraceBack server :4319]
        api[REST API<br/>token auth] --> replay[Replay engine<br/>policy checks]
        replay --> compare[Comparison engine]
    end

    db <--> api
    dash[Dashboard<br/>React] -- "Bearer token" --> api
    replay -- "x-traceback-replay header<br/>(not recorded again)" --> target[Target server]
    compare --> db
```

1. `traceback()` watches request body chunks as your app's own body parser reads them and mirrors `res.write`/`res.end`. Once the response has finished, it redacts the exchange and queues it for a batched SQLite transaction.
2. `traceback serve` starts the API and dashboard. It opens the same database file (SQLite WAL mode allows the app and server to use it concurrently).
3. When you replay a request, the server validates the target against the replay policy, rebuilds safe headers, sends the request with a timeout, redacts the new response, compares it with the original and stores both the replay and the comparison in one transaction.

More detail: [docs/architecture.md](docs/architecture.md).

## 4. Tech stack

| Area      | Choice                                           | Why                                                                  |
| --------- | ------------------------------------------------ | -------------------------------------------------------------------- |
| Language  | TypeScript (strict) on Node.js 22+               | One language from middleware to UI; shared types for API payloads    |
| Server    | Express 5, Zod 4                                 | Same framework as the apps being recorded; every input is validated  |
| Storage   | SQLite (better-sqlite3), Drizzle ORM             | Zero-setup, single file, transactional; typed queries and migrations |
| Dashboard | React 19, Vite, Tailwind CSS 4, Recharts, Lucide | Fast dev loop, small custom component set, dark-first UI             |
| Quality   | Vitest, Supertest, ESLint, Prettier              | Unit, integration and HTTP-level tests                               |
| Packaging | npm workspaces, Docker, Docker Compose           | Single repo, single install                                          |

## 5. Project structure

```text
apps/
  server/          REST API, auth, replay endpoint, CLI (traceback serve)
  dashboard/       React dashboard (built into apps/dashboard/dist and served by the server)
packages/
  shared/          Types and constants shared by server, core and dashboard
  core/            traceback() middleware, SQLite store, redaction, replay and comparison engines
    drizzle/       SQL migrations generated by drizzle-kit
examples/
  demo-api/        Instrumented Express API and seed script
docs/              Architecture, API, security notes, screenshots
```

## 6. Requirements

- Node.js **22.12 or newer** (developed on Node 24) and npm 10+
- A C/C++ toolchain only if `better-sqlite3` has no prebuilt binary for your platform
- Docker (optional) for the container setup

## 7. Quick start

```bash
git clone <your fork or this repository> traceback
cd traceback
npm install
cp .env.example .env    # optional: set TRACEBACK_TOKEN so the token survives restarts
npm run build
```

Run everything for development (TraceBack server, demo API and the dashboard dev server):

```bash
npm run dev
```

The server prints a sign-in link containing the access token, for example `http://127.0.0.1:4319/#token=...`. In development, open the dashboard at `http://localhost:5173/#token=<same token>`, since Vite proxies `/api` to the server.

Generate some traffic:

```bash
npm run seed
```

Then open **Request History**, pick a request and choose **Replay…**. To see a changed response, toggle the demo's feature flag and replay `GET /api/products`:

```bash
curl -X POST http://127.0.0.1:3000/admin/flags/products-v2 \
  -H "content-type: application/json" -d '{"enabled":true}'
```

To run the built version instead: `npm start` (server and dashboard on port 4319) and `npm run start:demo`.

## 8. Recording an Express app

Register the middleware **before** your routes. It can go before or after the body parsers; placing it first captures the raw bytes.

```ts
import express from "express";
import { traceback } from "@traceback/core";

const app = express();
app.use(
  traceback({
    dbPath: "./data/traceback.db", // same file the server reads (default: $TRACEBACK_DB or ./data/traceback.db)
    ignore: ["/health", /^\/assets\//], // path prefixes, RegExps or (req) => boolean
    maxBodyBytes: 64 * 1024, // larger bodies are stored truncated and marked as such
    redaction: { headers: ["x-tenant-secret"], fields: ["ssn_number"] },
  }),
);
app.use(express.json());
```

| Option           | Default                                                | Notes                                                          |
| ---------------- | ------------------------------------------------------ | -------------------------------------------------------------- |
| `dbPath`         | `$TRACEBACK_DB` or `./data/traceback.db`               | Directory is created if missing                                |
| `store`          | none                                                   | Pass an existing `TracebackStore` instead of `dbPath`          |
| `enabled`        | `$TRACEBACK_ENABLED`, else `NODE_ENV !== "production"` | When disabled, the middleware is a no-op and opens no database |
| `maxBodyBytes`   | `$TRACEBACK_MAX_BODY_BYTES` or 65536                   | Per body, request and response                                 |
| `ignore`         | none                                                   | Requests carrying `x-traceback-replay` are always skipped      |
| `redaction`      | built-in rules                                         | `{ headers, fields, patterns }` added to the defaults          |
| `targetOrigin`   | from the request                                       | Origin used for replays when none is given                     |
| `rulesRefreshMs` | 5000                                                   | How often rules added in the dashboard are picked up           |
| `onError`        | logs a warning                                         | Storage errors never break the request                         |

The returned middleware also exposes `store`, `flush()` and `close()`. Call `close()` on shutdown to flush pending writes.

## 9. Using the dashboard

- **Overview**: totals, success and failure counts, average duration, requests per hour (with a table view) and the most recent recordings.
- **Request History**: search by URL, filter by method and status class (`2xx`, `404`, `failed`, `incomplete`), sort by time or duration. Filters are kept in the URL so views can be bookmarked.
- **Request detail**: request and response tabs, headers, query parameters and bodies. Redacted values are highlighted, truncated bodies are labelled and binary bodies are reported by size only.
- **Replays**: every replay with its result (`identical`, `different`, `timeout`, `connection`…) and timing difference.
- **Settings**: custom redaction rules and the effective replay policy.
- **Documentation**: an in-app quick reference.

## 10. Replaying requests

Replay is treated as a potentially dangerous operation:

- **Nothing is replayed automatically.** Each replay is a single explicit API call or dialog submission.
- **State-changing methods** (POST, PUT, PATCH, DELETE…) are refused with `409 confirmation_required` unless the request includes `"confirm": true`. The dialog shows a warning and a confirmation checkbox.
- **Host allowlist**: targets must be on `TRACEBACK_REPLAY_ALLOWED_HOSTS` (default `localhost, 127.0.0.1, ::1`). Other hosts get `403 target_not_allowed`. Targets must be `http`/`https` and must not embed credentials.
- **No loops**: replaying to the TraceBack server itself is refused (`replay_loop`), and replayed requests carry `x-traceback-replay` so the middleware does not record them.
- **Safe headers**: hop-by-hop and host-specific headers (`Host`, `Content-Length`, `Connection`, `Transfer-Encoding`…) are recomputed. Headers that were redacted (Authorization, Cookie, API keys) are **never** forwarded. Supply fresh values as header overrides; overrides are stored redacted.
- **Bodies**: the recorded body is resent unchanged. If it was truncated or binary, the replay is refused (`422 body_unavailable`) unless you provide a body. If it contains redacted values, the response includes a warning.
- **Timeouts and failures**: a hard timeout covers the whole exchange (default 10 s, maximum 60 s). Timeouts and connection errors are stored as failed replays with a reason. Redirects are not followed, and response bodies are read up to the size limit.

## 11. Comparing responses

Every successful replay is compared with the recorded response:

| Aspect                     | Rule                                                                                                                                                                                                                                                 |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status                     | Reported when different                                                                                                                                                                                                                              |
| JSON bodies                | Structural diff over canonicalised (key-sorted) values; each `added`, `removed` and `changed` value is listed with its path (e.g. `$.items[2].price`). Type changes such as array → object are called out. Arrays are compared position by position. |
| Text bodies                | Line diff (longest common subsequence); long unchanged runs are collapsed                                                                                                                                                                            |
| Truncated or binary bodies | Reported as **not comparable**, never as equal                                                                                                                                                                                                       |
| Headers                    | Added, removed and changed headers. Headers that differ on every run (`date`, `etag`, `set-cookie`, `x-request-id`…) are still listed but marked _volatile_                                                                                          |
| Timing                     | Original and replay duration, delta and ratio                                                                                                                                                                                                        |

A replay counts as **identical** only when the status matches, the bodies were comparable and equal, and only volatile headers changed.

![Text diff of a replay](docs/screenshots/replay-text-diff.png)

## 12. Configuration

The server reads `TRACEBACK_*` environment variables (and a `.env` file in the working directory). See [.env.example](.env.example) for the full list.

| Variable                          | Default                   | Purpose                                            |
| --------------------------------- | ------------------------- | -------------------------------------------------- |
| `TRACEBACK_HOST`                  | `127.0.0.1`               | Interface to bind                                  |
| `TRACEBACK_PORT`                  | `4319`                    | Port                                               |
| `TRACEBACK_TOKEN`                 | random per start          | Access token (16+ characters)                      |
| `TRACEBACK_ALLOWED_HOSTS`         | none                      | Extra accepted `Host` header names                 |
| `TRACEBACK_DB`                    | `./data/traceback.db`     | SQLite file (server and middleware)                |
| `TRACEBACK_MAX_BODY_BYTES`        | `65536`                   | Stored body limit (recording and replay responses) |
| `TRACEBACK_ENABLED`               | unset                     | Force recording on or off in the middleware        |
| `TRACEBACK_REPLAY_ALLOWED_HOSTS`  | `localhost,127.0.0.1,::1` | Replay target allowlist; `*` allows any            |
| `TRACEBACK_REPLAY_TARGET`         | unset                     | Default replay base URL (e.g. a staging server)    |
| `TRACEBACK_REPLAY_TIMEOUT_MS`     | `10000`                   | Default replay timeout                             |
| `TRACEBACK_REPLAY_MAX_TIMEOUT_MS` | `60000`                   | Upper bound for per-replay timeouts                |
| `TRACEBACK_DASHBOARD_DIR`         | `apps/dashboard/dist`     | Serve a dashboard build from elsewhere             |

CLI flags override the environment: `traceback serve --port 4400 --host 127.0.0.1 --db ./other.db`.

## 13. API reference

All endpoints except `/api/health` require `Authorization: Bearer <token>`. Errors always look like:

```json
{ "error": { "code": "validation_error", "message": "The request is invalid.", "details": [] } }
```

| Method | Path                                | Description                                                                                          |
| ------ | ----------------------------------- | ---------------------------------------------------------------------------------------------------- |
| GET    | `/api/health`                       | Liveness check                                                                                       |
| GET    | `/api/stats?hours=24`               | Totals, hourly activity (1–720 hours) and recent recordings                                          |
| GET    | `/api/recordings`                   | `search`, `method`, `status`, `sort` (`timestamp`/`duration`), `order`, `page`, `pageSize` (max 200) |
| GET    | `/api/recordings/:id`               | Recording with request, response and replays                                                         |
| DELETE | `/api/recordings/:id`               | Delete a recording and its replays                                                                   |
| DELETE | `/api/recordings`                   | Delete all; body must be `{"confirm": true}`                                                         |
| POST   | `/api/recordings/:id/replay`        | Replay; body `{ targetUrl?, headers?, body?, timeoutMs?, confirm? }`                                 |
| GET    | `/api/replays`                      | Replays, newest first                                                                                |
| GET    | `/api/replays/:id`                  | Replay with full comparison                                                                          |
| GET    | `/api/settings`                     | Redaction rules and replay policy                                                                    |
| POST   | `/api/settings/redaction-rules`     | `{ "kind": "header" \| "field" \| "pattern", "pattern": "..." }`                                     |
| DELETE | `/api/settings/redaction-rules/:id` | Remove a rule                                                                                        |

Example:

```bash
curl -X POST http://127.0.0.1:4319/api/recordings/<id>/replay \
  -H "Authorization: Bearer $TRACEBACK_TOKEN" -H "Content-Type: application/json" \
  -d '{"confirm": true, "headers": {"Authorization": "Bearer <fresh token>"}, "timeoutMs": 5000}'
```

Full request and response shapes and error codes: [docs/api.md](docs/api.md).

## 14. Security

TraceBack stores real traffic, so it is built to be conservative:

- **Secrets are redacted before storage**, not when displayed, so the database never contains them and the dashboard cannot expose them.
- **The API and dashboard require a token**, compared in constant time. Without `TRACEBACK_TOKEN`, a random token is generated at each start.
- **Local by default**: the server binds to `127.0.0.1`, and requests whose `Host` header is not a known local name are rejected (protection against DNS rebinding).
- **Strict headers**: Content-Security-Policy, `X-Frame-Options: DENY`, `nosniff`, `no-referrer`, and `Cache-Control: no-store` on API responses.
- **Input limits**: Zod validation on every parameter and body, a 2 MiB JSON limit, header values without line breaks, regex rules capped at 500 characters, and at most four concurrent replays.
- **Replay restrictions** as described in [section 10](#10-replaying-requests).

Redaction is pattern-based and cannot recognise every secret, for example a token in a field called `data`. Add custom rules for your domain, and treat the database file as sensitive. Read [docs/security.md](docs/security.md) before using TraceBack anywhere but your own machine.

## 15. Testing and development

```bash
npm test             # Vitest: core, server API, demo API and dashboard helpers
npm run typecheck    # all workspaces, including tests
npm run lint         # ESLint (TypeScript + React Hooks rules)
npm run format:check # Prettier
npm run check        # all of the above
```

The tests use real SQLite databases (in memory and on disk) and real HTTP servers. Covered areas:

- **Recording**: request capture, raw and pre-parsed bodies, streamed responses, truncation, ignore rules, disabled mode, storage failures.
- **Persistence**: data survives reopening the file; filtering, search, sorting and pagination.
- **Redaction**: headers, nested JSON fields in every naming style, forms, query strings, tokens in text, custom rules, invalid rules.
- **Comparison**: key-order independence; added, removed and changed fields; type changes; capped output; text diffs; volatile headers; non-comparable bodies.
- **Replay**: success, header stripping and overrides, confirmation, body resend and override, timeouts, refused connections, invalid targets, allowlist, loop prevention, missing recordings.
- **API**: authentication, Host check, security headers, validation errors, malformed JSON, oversized bodies, the 404 format, guarded deletion.

After changing `packages/core/src/database/schema.ts`, generate a migration with `npm run db:generate`.

See [CONTRIBUTING.md](CONTRIBUTING.md) for conventions.

## 16. Docker

```bash
export TRACEBACK_TOKEN=$(openssl rand -hex 24)
docker compose up --build
```

This starts TraceBack on `http://localhost:4319` and the demo API on `http://localhost:3000`. Both are published on `127.0.0.1` only and share a named volume holding the SQLite database. Inside the Compose network, replays go to `http://demo-api:3000`. Open `http://localhost:4319/#token=$TRACEBACK_TOKEN`.

The image is multi-stage, runs as the unprivileged `node` user and stores data in `/data`.

> The Dockerfile and Compose file have not yet been verified with a real Docker build in this repository's development environment. Please report any issues.

## 17. Limitations and future work

**Limitations**

- **Stateful replay is not reproducible.** A replay hits the server _as it is now_. Responses that depend on the current time, randomness, database contents or external services will differ, and replaying non-idempotent requests (creating an order, sending an email) repeats the side effect. Use a disposable environment for those.
- Redacted credentials cannot be replayed; you must provide fresh ones.
- Express only; no Fastify, Koa or other frameworks yet.
- Bodies over the limit are truncated, and binary bodies (images, protobuf…) are not stored, so such requests cannot be replayed without an override or compared.
- Arrays are compared by position, so inserting an element near the start reports a change for every following element.
- SQLite suits a developer machine or a single host. Many busy processes writing to one file will contend for the write lock.
- WebSockets, Server-Sent Events and HTTP/2-specific features are not recorded.
- No retention policy yet; clear history from the dashboard or the API.

**Future work**

- Adapters for Fastify, Koa and plain `node:http`
- Retention and size-based cleanup
- Identity-aware array diffing (match elements by `id`)
- Ignore rules for comparisons (e.g. "ignore `$.timestamp`")
- Exporting a recording as `curl` or a test fixture
- Batch replay of a filtered set, with the same confirmation rules
- Continuous integration workflow

Known development-only advisory: `npm audit` reports moderate issues in an `esbuild` copy bundled with `drizzle-kit` (used only to generate migrations). It is not shipped in the runtime image.

## License

[MIT](LICENSE) © DEVOZZE
