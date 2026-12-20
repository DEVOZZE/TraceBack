import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ArrowLeft, Play, Trash2 } from "lucide-react";
import type { RecordingDetail as Recording, ReplaySummary } from "@traceback/shared";
import { BodyView } from "../components/BodyView";
import { HeadersTable } from "../components/HeadersTable";
import { ReplayDialog } from "../components/ReplayDialog";
import {
  Badge,
  Button,
  Card,
  cx,
  ErrorState,
  KeyValue,
  Loading,
  MethodBadge,
  PageHeader,
  StatusBadge,
} from "../components/ui";
import { api, ApiError, useApi } from "../lib/api";
import { formatDelta, formatDuration, formatRelative, formatTimestamp } from "../lib/format";

type Tab = "request" | "response";

export function ReplayResult({ replay }: { replay: ReplaySummary }) {
  if (replay.error) return <Badge tone="danger">{replay.error.kind}</Badge>;
  if (!replay.comparison) return <Badge>not compared</Badge>;
  if (replay.comparison.identical) return <Badge tone="success">identical</Badge>;
  if (replay.comparison.bodyKind === "not_comparable" && !replay.comparison.statusChanged) {
    return <Badge tone="warning">not comparable</Badge>;
  }
  return <Badge tone="warning">different</Badge>;
}

export function RecordingDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { data, error, loading, reload } = useApi<Recording>(
    `/recordings/${encodeURIComponent(id)}`,
  );
  const [tab, setTab] = useState<Tab>("response");
  const [replaying, setReplaying] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (error) {
    return error instanceof ApiError && error.status === 404 ? (
      <PageHeader title="Recording not found" description="It may have been deleted." />
    ) : (
      <ErrorState error={error} onRetry={reload} />
    );
  }
  if (!data || loading) return <Loading />;

  const queryEntries = Object.entries(data.request.query);

  return (
    <>
      <Link
        to="/recordings"
        className="mb-4 inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-zinc-100"
      >
        <ArrowLeft className="size-4" aria-hidden /> Request History
      </Link>
      <PageHeader
        title={
          <span className="flex min-w-0 items-center gap-3">
            <MethodBadge method={data.method} />
            <span className="truncate font-mono text-lg" title={data.url}>
              {data.url}
            </span>
          </span>
        }
        actions={
          <>
            {confirmDelete ? (
              <>
                <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                  Cancel
                </Button>
                <Button
                  variant="danger"
                  onClick={() =>
                    void api(`/recordings/${encodeURIComponent(data.id)}`, {
                      method: "DELETE",
                    }).then(() => navigate("/recordings"))
                  }
                >
                  Delete recording
                </Button>
              </>
            ) : (
              <Button
                variant="ghost"
                onClick={() => setConfirmDelete(true)}
                aria-label="Delete recording"
              >
                <Trash2 className="size-4" aria-hidden />
              </Button>
            )}
            <Button variant="primary" onClick={() => setReplaying(true)}>
              <Play className="size-4" aria-hidden /> Replay…
            </Button>
          </>
        }
      />

      <Card className="mb-6">
        <dl className="grid grid-cols-2 gap-4 p-4 md:grid-cols-5">
          <KeyValue label="Status">
            <StatusBadge status={data.statusCode} completed={data.completed} />
          </KeyValue>
          <KeyValue label="Duration">
            <span className="font-mono">{formatDuration(data.durationMs)}</span>
          </KeyValue>
          <KeyValue label="Recorded">
            <span title={data.startedAt}>{formatTimestamp(data.startedAt)}</span>
          </KeyValue>
          <KeyValue label="Origin">
            <span className="font-mono">{data.targetOrigin ?? "unknown"}</span>
          </KeyValue>
          <KeyValue label="ID">
            <span className="font-mono text-xs text-zinc-400">{data.id}</span>
          </KeyValue>
        </dl>
        {!data.completed && (
          <p className="border-t border-zinc-800 px-4 py-2 text-sm text-amber-200/90">
            The connection closed before the response finished; the response may be incomplete.
          </p>
        )}
      </Card>

      <div className="mb-3 flex gap-1 border-b border-zinc-800" role="tablist">
        {(["request", "response"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cx(
              "-mb-px border-b-2 px-3 py-2 text-sm capitalize",
              tab === t
                ? "border-emerald-400 text-zinc-50"
                : "border-transparent text-zinc-400 hover:text-zinc-200",
            )}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "request" ? (
        <div className="space-y-4" role="tabpanel">
          {queryEntries.length > 0 && (
            <Card title="Query parameters">
              <HeadersTable
                headers={Object.fromEntries(
                  queryEntries.map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : v]),
                )}
              />
            </Card>
          )}
          <Card title="Headers">
            <HeadersTable headers={data.request.headers} />
          </Card>
          <Card title="Body">
            <BodyView body={data.request.body} />
          </Card>
        </div>
      ) : data.response ? (
        <div className="space-y-4" role="tabpanel">
          <Card title="Headers">
            <HeadersTable headers={data.response.headers} />
          </Card>
          <Card title="Body">
            <BodyView body={data.response.body} />
          </Card>
        </div>
      ) : (
        <Card>
          <p className="px-4 py-6 text-sm text-zinc-400" role="tabpanel">
            No response was sent before the connection closed.
          </p>
        </Card>
      )}

      <Card title={`Replays (${data.replays.length})`} className="mt-6">
        {data.replays.length === 0 ? (
          <p className="px-4 py-6 text-sm text-zinc-500">
            This request has not been replayed. Replays only run when you start them.
          </p>
        ) : (
          <table className="w-full text-left text-sm">
            <tbody>
              {data.replays.map((r) => (
                <tr
                  key={r.id}
                  className="border-b border-zinc-800/60 last:border-0 hover:bg-zinc-800/40"
                >
                  <td className="px-4 py-2">
                    <Link
                      to={`/replays/${r.id}`}
                      className="text-zinc-200 hover:text-white"
                      title={formatTimestamp(r.startedAt)}
                    >
                      {formatRelative(r.startedAt)}
                    </Link>
                  </td>
                  <td className="max-w-xs truncate px-4 py-2 font-mono text-[13px] text-zinc-400">
                    {r.targetUrl}
                  </td>
                  <td className="px-4 py-2">
                    <StatusBadge status={r.statusCode} />
                  </td>
                  <td className="px-4 py-2">
                    <ReplayResult replay={r} />
                  </td>
                  <td className="px-4 py-2 text-right font-mono text-[13px] text-zinc-400">
                    {formatDelta(r.comparison?.deltaMs)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {replaying && <ReplayDialog recording={data} onClose={() => setReplaying(false)} />}
    </>
  );
}
