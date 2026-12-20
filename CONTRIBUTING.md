# Contributing to TraceBack

Thanks for helping! This guide covers the local setup and the conventions the code follows.

## Setup

```bash
npm install
npm run build      # builds shared, core, server, demo and dashboard
npm run dev        # server (4319), demo API (3000) and dashboard dev server (5173)
npm run seed       # send sample traffic to the demo API
```

Set `TRACEBACK_TOKEN` in `.env` (see `.env.example`) so the access token survives server restarts during
development.

## Before opening a pull request

```bash
npm run check      # typecheck + lint + format check + tests
```

All four must pass. Use `npm run format` to fix formatting.

## Guidelines

- **Tests with every behaviour change.** Core logic is tested in `packages/core/test`, HTTP behaviour in
  `apps/server/test`. Tests use real SQLite (`:memory:` or a temp file) and real HTTP servers; avoid mocking the
  database.
- **Security first.** Anything that touches stored data must keep the guarantee that secrets are redacted before
  storage. Anything that touches replay must keep it explicit, allow-listed and non-recursive. Explain security
  implications in the pull request.
- **Validate at the boundary.** New API inputs get a Zod schema in `apps/server/src/schemas.ts`, and errors use
  `TracebackError(code, message, status)` so they reach clients in the standard `{ error: { code, message } }`
  shape.
- **Shared types** for API payloads live in `packages/shared` and are used by both server and dashboard.
- **Schema changes**: edit `packages/core/src/database/schema.ts`, then run `npm run db:generate` and commit the
  generated migration. Never edit a migration that has been released.
- **No `console.log`** outside CLI entry points and examples; use `onError` callbacks or `console.warn`/`error`.
- **Dashboard**: keep it accessible (labelled controls, keyboard-reachable actions, colour never the only signal).

## Commit messages

Use the conventional style already in the history (`feat:`, `fix:`, `docs:`, `test:`, `chore:`), with a short
imperative subject and a body explaining _why_ when it isn't obvious.

## Reporting bugs

Use the bug report template. Include the TraceBack version or commit, Node version, OS, steps to reproduce and,
if relevant, a redacted example request. **Never paste real tokens or production data into an issue.**
