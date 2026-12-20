import { useState } from "react";
import { Link, useLocation, useParams } from "react-router";
import { ArrowLeft, ArrowRight, CircleCheck, CircleX, Info, TriangleAlert } from "lucide-react";
import type { RecordingDetail, ReplayDetail as Replay } from "@traceback/shared";
import { BodyView } from "../components/BodyView";
import { BodyDiff, HeaderDiff } from "../components/DiffViewer";
import { HeadersTable } from "../components/HeadersTable";
import {
  Card,
  cx,
  ErrorState,
  KeyValue,
  Loading,
  MethodBadge,
  PageHeader,
  StatusBadge,
} from "../components/ui";
import { ApiError, useApi } from "../lib/api";
import { formatDelta, formatDuration, formatRatio, formatTimestamp } from "../lib/format";

function Verdict({ replay }: { replay: Replay }) {
  const c = replay.comparison;
  if (replay.error) {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-rose-500/30 bg-rose-500/5 p-4">
        <CircleX className="mt-0.5 size-5 shrink-0 text-rose-400" aria-hidden />
        <div>
          <p className="font-medium text-rose-100">
            Replay failed:{" "}
            {replay.error.kind === "timeout"
              ? "timed out"
              : replay.error.kind === "connection"
                ? "connection error"
                : "error"}
          </p>
          <p className="mt-0.5 font-mono text-sm text-rose-200/80">{replay.error.message}</p>
        </div>
      </div>
    );
  }
  if (!c) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 text-sm text-zinc-300">
        <Info className="size-5 text-zinc-500" aria-hidden />
        The original request has no stored response, so there is nothing to compare against.
      </div>
    );
  }
  const bodyChanges = c.body.added + c.body.removed + c.body.changed;
  const headerChanges = c.headers.filter((h) => !h.volatile).length;
  const parts = [
    c.status.changed && `status ${c.status.original} → ${c.status.replay}`,
    bodyChanges > 0 && `${bodyChanges} body change${bodyChanges === 1 ? "" : "s"}`,
    c.body.kind === "not_comparable" && "body not comparable",
    headerChanges > 0 && `${headerChanges} header change${headerChanges === 1 ? "" : "s"}`,
  ].filter(Boolean);

  return c.identical ? (
    <div className="flex items-center gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4">
      <CircleCheck className="size-5 text-emerald-400" aria-hidden />
      <p className="font-medium text-emerald-100">Identical response</p>
      <p className="text-sm text-emerald-200/70">
        Same status, body and headers (ignoring headers that vary per run).
      </p>
    </div>
  ) : (
    <div className="flex items-center gap-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-4">
      <TriangleAlert className="size-5 text-amber-400" aria-hidden />
      <p className="font-medium text-amber-100">Response differs</p>
      <p className="text-sm text-amber-200/80">{parts.join(" · ")}</p>
    </div>
  );
}

/** The original response body, loaded only when its tab is opened. */
function OriginalBody({ recordingId }: { recordingId: string }) {
  const { data, error } = useApi<RecordingDetail>(`/recordings/${encodeURIComponent(recordingId)}`);
  if (error) return <p className="px-4 py-6 text-sm text-rose-300">{error.message}</p>;
  if (!data) return <Loading />;
  return <BodyView body={data.response?.body ?? null} />;
}

export function ReplayDetail() {
  const { id = "" } = useParams();
  const location = useLocation();
  const warnings = (location.state as { warnings?: string[] } | null)?.warnings ?? [];
  const { data, error, loading, reload } = useApi<Replay>(`/replays/${encodeURIComponent(id)}`);
  const [bodyTab, setBodyTab] = useState<"diff" | "original" | "replay">("diff");

  if (error) {
    return error instanceof ApiError && error.status === 404 ? (
      <PageHeader
        title="Replay not found"
        description="It may have been deleted with its recording."
      />
    ) : (
      <ErrorState error={error} onRetry={reload} />
    );
  }
  if (!data || loading) return <Loading />;
  const c = data.comparison;

  return (
    <>
      <Link
        to={`/recordings/${data.recordingId}`}
        className="mb-4 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-zinc-100"
      >
        <ArrowLeft className="size-4" aria-hidden /> Original request
      </Link>
      <PageHeader
        title={
          <span className="flex min-w-0 items-center gap-3">
            <MethodBadge method={data.recording.method} />
            <span className="truncate font-mono text-lg">{data.recording.url}</span>
          </span>
        }
        description={
          <>
            Replayed {formatTimestamp(data.startedAt)} to{" "}
            <span className="font-mono">{data.targetUrl}</span>
          </>
        }
      />

      <div className="space-y-4">
        {warnings.length > 0 && (
          <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-4 text-sm text-sky-100">
            <p className="mb-1 flex items-center gap-2 font-medium">
              <Info className="size-4 text-sky-300" aria-hidden /> Notes about this replay
            </p>
            <ul className="list-disc space-y-0.5 pl-6 text-sky-100/80">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>
        )}
        <Verdict replay={data} />

        <Card>
          <dl className="grid grid-cols-2 gap-4 p-4 md:grid-cols-4">
            <KeyValue label="Status">
              <span className="flex items-center gap-2">
                <StatusBadge
                  status={data.recording.statusCode}
                  completed={data.recording.completed}
                />
                <ArrowRight className="size-3.5 text-zinc-500" aria-label="became" />
                <StatusBadge status={data.statusCode} />
              </span>
            </KeyValue>
            <KeyValue label="Original duration">
              <span className="font-mono">{formatDuration(data.recording.durationMs)}</span>
            </KeyValue>
            <KeyValue label="Replay duration">
              <span className="font-mono">{formatDuration(data.durationMs)}</span>
            </KeyValue>
            <KeyValue label="Difference">
              <span
                className={cx(
                  "font-mono",
                  (c?.timing.deltaMs ?? 0) > 0 ? "text-amber-300" : "text-emerald-300",
                  (c?.timing.deltaMs ?? null) === null && "text-zinc-400",
                )}
              >
                {formatDelta(c?.timing.deltaMs)}
                {c && c.timing.ratio !== null && (
                  <span className="ml-1 text-zinc-500">({formatRatio(c.timing.ratio)})</span>
                )}
              </span>
            </KeyValue>
          </dl>
        </Card>

        {data.response && (
          <Card
            title="Body"
            actions={
              <div className="flex rounded-md border border-zinc-800 p-0.5 text-xs" role="tablist">
                {(
                  [
                    ["diff", "Differences"],
                    ["original", "Original"],
                    ["replay", "Replay"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={bodyTab === key}
                    onClick={() => setBodyTab(key)}
                    className={cx(
                      "rounded px-2.5 py-1",
                      bodyTab === key
                        ? "bg-zinc-800 text-zinc-100"
                        : "text-zinc-400 hover:text-zinc-200",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            }
          >
            {bodyTab === "diff" &&
              (c ? (
                <BodyDiff body={c.body} />
              ) : (
                <p className="px-4 py-6 text-sm text-zinc-500">Not compared.</p>
              ))}
            {bodyTab === "original" && <OriginalBody recordingId={data.recordingId} />}
            {bodyTab === "replay" && <BodyView body={data.response.body} />}
          </Card>
        )}

        {c && (
          <Card title="Response headers">
            <HeaderDiff changes={c.headers} />
          </Card>
        )}

        <Card title="Request headers sent">
          <HeadersTable headers={data.requestHeaders} />
        </Card>
      </div>
    </>
  );
}
