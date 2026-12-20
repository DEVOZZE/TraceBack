# Security notes

TraceBack handles recorded production-like traffic. This page lists what it does to protect that data, and what it
cannot do for you.

## Threat model

TraceBack is designed for a developer's own machine or a trusted internal host. The main risks are:

1. Secrets in recorded traffic ending up on disk or on screen.
2. Other software on the machine, or a malicious web page, reaching the local API.
3. A replay causing unintended side effects or being used to make requests to arbitrary hosts (SSRF).

## Data at rest

- Redaction runs **before** storage. Sensitive headers, sensitive JSON, form and query fields, bearer and basic
  credentials, JWTs and `user:password@` URL credentials are replaced with `[REDACTED]`.
- Field matching normalises names (`refresh_token`, `refreshToken` and `Refresh-Token` all match).
- Truncated JSON (over the size limit) is redacted with a text pass, since it cannot be parsed.
- The database file is still sensitive: request paths, IDs, e-mail addresses and other personal data are not
  redacted unless you add rules. Keep it out of version control (`data/` and `*.db*` are git-ignored) and delete it
  when you are done.

**Redaction is best effort.** A secret in an innocently named field (`{"data": "sk_live_..."}`) is only caught if a
pattern rule matches it. Add `pattern` rules for your token formats.

## Access to the API and dashboard

- Bearer token on every endpoint except `/api/health`, compared in constant time (SHA-256 then
  `timingSafeEqual`). Set `TRACEBACK_TOKEN` to at least 16 random characters, or let the server generate one per
  start.
- Binds to `127.0.0.1` by default. Binding to `0.0.0.0` prints a warning. If you must expose it, put it behind TLS
  and an authenticating proxy.
- `Host` header allowlist against DNS rebinding.
- CSP `default-src 'self'` with `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, `no-referrer`,
  same-origin COOP/CORP, and `Cache-Control: no-store` on API responses. CORS is not enabled, so other origins cannot
  read API responses.
- The token is delivered in the URL fragment, which browsers do not send to servers, and is removed from the
  address bar right away.

## Replay

- Never automatic. Non-safe methods need explicit confirmation.
- Target allowlist (default loopback only) and http(s) only. URLs with credentials are rejected. Note that the
  allowlist is checked by hostname: a name on the list that resolves to an internal address will be reached.
- Requests to the TraceBack server itself are refused, and replayed requests are marked and not re-recorded.
- Redacted and hop-by-hop headers are never forwarded. Overrides are validated (RFC 7230 names, no CR/LF) and stored
  redacted.
- Hard timeout, no redirect following, response size cap and at most four concurrent replays.
- The replay policy comes from the server's environment and cannot be changed from the browser.

## Reporting a vulnerability

Please open a private security advisory on the repository rather than a public issue.
