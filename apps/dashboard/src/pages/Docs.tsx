import type { ReactNode } from "react";
import { Card, CopyButton, PageHeader } from "../components/ui";

function Code({ children }: { children: string }) {
  return (
    <div className="group relative">
      <pre className="overflow-x-auto rounded-md border border-zinc-800 bg-zinc-950 p-3 font-mono text-[13px] leading-6 text-zinc-300">
        {children}
      </pre>
      <div className="absolute top-1.5 right-1.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
        <CopyButton text={children} />
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card title={title}>
      <div className="space-y-3 p-4 text-sm leading-relaxed text-zinc-300 [&_code]:font-mono [&_code]:text-zinc-100">
        {children}
      </div>
    </Card>
  );
}

const ENDPOINTS: Array<[string, string, string]> = [
  ["GET", "/api/health", "Liveness check (no token needed)"],
  ["GET", "/api/stats?hours=24", "Totals, hourly activity and recent recordings"],
  ["GET", "/api/recordings", "List with search, method, status, sort, order, page, pageSize"],
  ["GET", "/api/recordings/:id", "Full request, response and its replays"],
  ["DELETE", "/api/recordings/:id", "Delete one recording"],
  ["DELETE", "/api/recordings", 'Delete everything; body must be {"confirm": true}'],
  [
    "POST",
    "/api/recordings/:id/replay",
    "Replay; body: targetUrl, headers, body, timeoutMs, confirm",
  ],
  ["GET", "/api/replays", "List replays"],
  ["GET", "/api/replays/:id", "Replay with full comparison"],
  ["GET", "/api/settings", "Redaction defaults, custom rules and replay policy"],
  [
    "POST",
    "/api/settings/redaction-rules",
    'Add a rule: {"kind": "header"|"field"|"pattern", "pattern": "..."}',
  ],
  ["DELETE", "/api/settings/redaction-rules/:id", "Remove a rule"],
];

export function Docs() {
  return (
    <>
      <PageHeader
        title="Documentation"
        description="Record, inspect, replay and compare HTTP traffic."
      />
      <div className="space-y-6">
        <Section title="1. Record requests from an Express app">
          <p>
            Add the middleware before your routes and body parsers. It stores each request and
            response in the same SQLite database this server reads.
          </p>
          <Code>{`import express from "express";
import { traceback } from "@traceback/core";

const app = express();
app.use(traceback({ dbPath: "./data/traceback.db" }));
app.use(express.json());`}</Code>
          <p>
            Recording is off when <code>NODE_ENV=production</code> unless you set{" "}
            <code>TRACEBACK_ENABLED=true</code>. Bodies above <code>maxBodyBytes</code> (64 KB by
            default) are truncated; binary bodies are not stored.
          </p>
        </Section>

        <Section title="2. What is redacted">
          <p>
            Redaction happens <strong>before</strong> anything is written to disk, so secrets never
            reach the database or this dashboard. By default it covers Authorization, Cookie,
            Set-Cookie and API-key headers; fields whose names contain password, secret, token,
            apikey and similar; bearer tokens, JWTs and credentials in URLs inside text. Add your
            own rules under Settings.
          </p>
        </Section>

        <Section title="3. Replaying safely">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Replays only run when you start one; nothing is replayed automatically.</li>
            <li>
              POST, PUT, PATCH and DELETE require explicit confirmation because they can change data
              on the target.
            </li>
            <li>
              Targets must be on the host allowlist (<code>TRACEBACK_REPLAY_ALLOWED_HOSTS</code>,
              localhost by default). Replays to the TraceBack server itself are refused.
            </li>
            <li>
              Redacted headers are never sent. Supply fresh credentials as header overrides when an
              endpoint needs them. Connection-level headers (Host, Content-Length…) are recomputed.
            </li>
            <li>
              Replayed requests carry <code>x-traceback-replay</code>, and the middleware does not
              record them, so a replay cannot record itself.
            </li>
          </ul>
        </Section>

        <Section title="4. Reading comparisons">
          <p>
            JSON bodies are compared structurally: key order is ignored, and every added, removed or
            changed value is listed with its path. Arrays are compared position by position. Other
            text is diffed line by line. Headers such as <code>date</code> and <code>etag</code>{" "}
            that differ on every run are still shown but marked volatile, and do not make a replay
            count as different. Truncated or binary bodies are reported as not comparable rather
            than silently treated as equal.
          </p>
          <p>
            A replay hits the server as it is <em>now</em>. Responses that depend on time,
            randomness or data changed since the recording will differ; that is expected, not a bug.
          </p>
        </Section>

        <Section title="5. API">
          <p>
            Every endpoint except <code>/api/health</code> needs{" "}
            <code>Authorization: Bearer &lt;token&gt;</code>. Errors use{" "}
            <code>{`{ "error": { "code", "message", "details" } }`}</code>.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <tbody>
                {ENDPOINTS.map(([method, path, what]) => (
                  <tr key={method + path} className="border-b border-zinc-800/60 last:border-0">
                    <td className="py-1.5 pr-4 font-mono text-zinc-400">{method}</td>
                    <td className="py-1.5 pr-4 font-mono text-zinc-100">{path}</td>
                    <td className="py-1.5 text-zinc-400">{what}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Code>{`curl -H "Authorization: Bearer $TRACEBACK_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"confirm": true, "headers": {"Authorization": "Bearer <fresh token>"}}' \\
  http://127.0.0.1:4319/api/recordings/<id>/replay`}</Code>
        </Section>
      </div>
    </>
  );
}
