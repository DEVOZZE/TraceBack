import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router";
import { AlertTriangle, Plus, ShieldAlert, Trash2, X } from "lucide-react";
import { REDACTED, SAFE_METHODS } from "@traceback/shared";
import type { RecordingDetail, ReplayDetail, ReplayRequest, Settings } from "@traceback/shared";
import { api, ApiError, useApi } from "../lib/api";
import { Button, cx, inputClass } from "./ui";

interface HeaderRow {
  id: number;
  name: string;
  value: string;
}

/**
 * Collects replay options. Replays only happen from here, one at a time and
 * on explicit request; state-changing methods need an extra confirmation.
 */
export function ReplayDialog({
  recording,
  onClose,
}: {
  recording: RecordingDetail;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const settings = useApi<Settings>("/settings");
  const unsafe = !SAFE_METHODS.includes(recording.method);
  const hasBody = recording.method !== "GET" && recording.method !== "HEAD";
  const redactedHeaders = Object.entries(recording.request.headers)
    .filter(([, value]) => value.includes(REDACTED))
    .map(([name]) => name);
  const recordedBody = recording.request.body;
  const bodyUnavailable = recordedBody.encoding === "omitted" || recordedBody.truncated;

  const [targetUrl, setTargetUrl] = useState("");
  const [timeoutMs, setTimeoutMs] = useState("");
  const [headers, setHeaders] = useState<HeaderRow[]>(() =>
    redactedHeaders.map((name, i) => ({ id: i, name, value: "" })),
  );
  const [overrideBody, setOverrideBody] = useState(bodyUnavailable && hasBody);
  const [body, setBody] = useState(recordedBody.content ?? "");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const defaultTarget = settings.data?.replay.defaultTargetUrl ?? recording.targetOrigin ?? "";

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const overrides = Object.fromEntries(
      headers.filter((h) => h.name.trim() && h.value !== "").map((h) => [h.name.trim(), h.value]),
    );
    const request: ReplayRequest = {
      ...(targetUrl.trim() ? { targetUrl: targetUrl.trim() } : {}),
      ...(timeoutMs ? { timeoutMs: Number(timeoutMs) } : {}),
      ...(Object.keys(overrides).length ? { headers: overrides } : {}),
      ...(hasBody && overrideBody ? { body } : {}),
      ...(unsafe ? { confirm: confirmed } : {}),
    };
    try {
      const replay = await api<ReplayDetail>(`/recordings/${recording.id}/replay`, {
        method: "POST",
        body: request,
      });
      navigate(`/replays/${replay.id}`, { state: { warnings: replay.warnings ?? [] } });
    } catch (e) {
      const details =
        e instanceof ApiError && Array.isArray(e.details)
          ? (e.details as Array<{ path: string; message: string }>).map(
              (d) => `${d.path}: ${d.message}`,
            )
          : [];
      setError([(e as Error).message, ...details].join(" "));
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      className="m-auto w-full max-w-2xl rounded-xl border border-zinc-800 bg-zinc-900 p-0 text-zinc-200 backdrop:bg-black/70"
      aria-labelledby="replay-title"
    >
      <form onSubmit={submit}>
        <header className="flex items-center justify-between border-b border-zinc-800 px-5 py-3">
          <h2 id="replay-title" className="font-medium text-zinc-50">
            Replay{" "}
            <span className="font-mono text-sm text-zinc-400">
              {recording.method} {recording.path}
            </span>
          </h2>
          <Button variant="ghost" onClick={() => dialogRef.current?.close()} aria-label="Close">
            <X className="size-4" aria-hidden />
          </Button>
        </header>

        <div className="max-h-[70vh] space-y-5 overflow-y-auto px-5 py-4">
          {unsafe && (
            <div className="flex gap-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-100">
              <ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-300" aria-hidden />
              <p>
                <strong>{recording.method}</strong> requests usually change data. Replaying can
                create, modify or delete records on the target. Make sure the target is a server you
                are allowed to change.
              </p>
            </div>
          )}

          <div>
            <label htmlFor="target" className="text-sm font-medium text-zinc-300">
              Target URL
            </label>
            <input
              id="target"
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              placeholder={defaultTarget || "http://localhost:3000"}
              className={cx(inputClass, "mt-1.5 w-full font-mono")}
            />
            <p className="mt-1 text-xs text-zinc-500">
              Leave empty to use{" "}
              {defaultTarget ? (
                <code className="font-mono">{defaultTarget}</code>
              ) : (
                "the recorded origin"
              )}
              . The recorded path and query are appended. Allowed hosts:{" "}
              {settings.data?.replay.allowedHosts.join(", ") ?? "…"}.
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-zinc-300">Header overrides</span>
              <Button
                variant="ghost"
                className="px-2 py-1 text-xs"
                onClick={() => setHeaders([...headers, { id: Date.now(), name: "", value: "" }])}
              >
                <Plus className="size-3.5" aria-hidden /> Add header
              </Button>
            </div>
            {redactedHeaders.length > 0 && (
              <p className="mt-1 text-xs text-zinc-500">
                {redactedHeaders.join(", ")} {redactedHeaders.length === 1 ? "was" : "were"}{" "}
                redacted when recorded and will not be sent unless you provide a value.
              </p>
            )}
            <div className="mt-2 space-y-2">
              {headers.map((row) => (
                <div key={row.id} className="flex gap-2">
                  <input
                    aria-label="Header name"
                    value={row.name}
                    onChange={(e) =>
                      setHeaders(
                        headers.map((h) => (h.id === row.id ? { ...h, name: e.target.value } : h)),
                      )
                    }
                    placeholder="header-name"
                    className={cx(inputClass, "w-2/5 font-mono")}
                  />
                  <input
                    aria-label={`Value for ${row.name || "header"}`}
                    type={/auth|cookie|token|key|secret/i.test(row.name) ? "password" : "text"}
                    autoComplete="off"
                    value={row.value}
                    onChange={(e) =>
                      setHeaders(
                        headers.map((h) => (h.id === row.id ? { ...h, value: e.target.value } : h)),
                      )
                    }
                    placeholder="value"
                    className={cx(inputClass, "flex-1 font-mono")}
                  />
                  <Button
                    variant="ghost"
                    aria-label={`Remove ${row.name || "header"}`}
                    onClick={() => setHeaders(headers.filter((h) => h.id !== row.id))}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                </div>
              ))}
            </div>
          </div>

          {hasBody && (
            <div>
              <label className="flex items-center gap-2 text-sm font-medium text-zinc-300">
                <input
                  type="checkbox"
                  checked={overrideBody}
                  disabled={bodyUnavailable}
                  onChange={(e) => setOverrideBody(e.target.checked)}
                  className="accent-emerald-500"
                />
                Send a different body
              </label>
              {bodyUnavailable && (
                <p className="mt-1 text-xs text-amber-300/90">
                  The recorded body was binary or truncated, so you must provide one.
                </p>
              )}
              {!overrideBody && recordedBody.content?.includes(REDACTED) && (
                <p className="mt-1 text-xs text-amber-300/90">
                  The recorded body contains redacted values; they will be sent as &quot;{REDACTED}
                  &quot;.
                </p>
              )}
              {overrideBody && (
                <textarea
                  aria-label="Request body"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  rows={8}
                  spellCheck={false}
                  className={cx(inputClass, "mt-2 w-full font-mono text-[13px]")}
                />
              )}
            </div>
          )}

          <div>
            <label htmlFor="timeout" className="text-sm font-medium text-zinc-300">
              Timeout (ms)
            </label>
            <input
              id="timeout"
              type="number"
              min={1}
              max={settings.data?.replay.maxTimeoutMs}
              value={timeoutMs}
              onChange={(e) => setTimeoutMs(e.target.value)}
              placeholder={String(settings.data?.replay.defaultTimeoutMs ?? 10000)}
              className={cx(inputClass, "mt-1.5 w-40 font-mono")}
            />
          </div>

          {unsafe && (
            <label className="flex items-start gap-2 text-sm text-zinc-200">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-0.5 accent-amber-500"
              />
              I understand this {recording.method} request may change data on the target server.
            </label>
          )}

          {error && (
            <p
              role="alert"
              className="flex gap-2 rounded-md bg-rose-500/10 p-3 text-sm text-rose-200"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              {error}
            </p>
          )}
        </div>

        <footer className="flex justify-end gap-2 border-t border-zinc-800 px-5 py-3">
          <Button variant="ghost" onClick={() => dialogRef.current?.close()}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={busy || (unsafe && !confirmed)}>
            {busy ? "Replaying…" : "Replay request"}
          </Button>
        </footer>
      </form>
    </dialog>
  );
}
