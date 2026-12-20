import { useState } from "react";
import { useNavigate } from "react-router";
import { Repeat } from "lucide-react";
import type { Page, ReplayListItem } from "@traceback/shared";
import {
  Card,
  EmptyState,
  ErrorState,
  Loading,
  MethodBadge,
  PageHeader,
  Pagination,
  StatusBadge,
} from "../components/ui";
import { useApi } from "../lib/api";
import { formatDelta, formatRelative, formatTimestamp } from "../lib/format";
import { ReplayResult } from "./RecordingDetail";

export function Replays() {
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useApi<Page<ReplayListItem>>(
    `/replays?page=${page}&pageSize=50`,
  );

  return (
    <>
      <PageHeader
        title="Replays"
        description="Each replay is stored separately with a comparison against the original response."
      />
      <Card>
        {error && (
          <div className="p-3">
            <ErrorState error={error} onRetry={reload} />
          </div>
        )}
        {!data && loading && <Loading />}
        {data &&
          (data.items.length === 0 ? (
            <EmptyState icon={<Repeat className="size-5" aria-hidden />} title="No replays yet">
              Open a request in the history and choose Replay to send it again and compare the
              responses.
            </EmptyState>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-zinc-500">
                    <tr className="border-b border-zinc-800">
                      <th className="px-4 py-2 font-medium">Replayed</th>
                      <th className="px-4 py-2 font-medium">Request</th>
                      <th className="px-4 py-2 font-medium">Target</th>
                      <th className="px-4 py-2 font-medium">Status</th>
                      <th className="px-4 py-2 font-medium">Result</th>
                      <th className="px-4 py-2 text-right font-medium">Timing Δ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((r) => (
                      <tr
                        key={r.id}
                        onClick={() => navigate(`/replays/${r.id}`)}
                        className="cursor-pointer border-b border-zinc-800/60 last:border-0 hover:bg-zinc-800/40"
                      >
                        <td
                          className="px-4 py-2 whitespace-nowrap text-zinc-300"
                          title={formatTimestamp(r.startedAt)}
                        >
                          <a
                            href={`/replays/${r.id}`}
                            onClick={(e) => {
                              e.preventDefault();
                              navigate(`/replays/${r.id}`);
                            }}
                          >
                            {formatRelative(r.startedAt)}
                          </a>
                        </td>
                        <td className="max-w-xs px-4 py-2">
                          <span className="flex items-center">
                            <MethodBadge method={r.method} />
                            <span className="truncate font-mono text-[13px] text-zinc-200">
                              {r.url}
                            </span>
                          </span>
                        </td>
                        <td className="max-w-56 truncate px-4 py-2 font-mono text-[13px] text-zinc-400">
                          {new URL(r.targetUrl).host}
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
              </div>
              <Pagination
                page={data.page}
                pageSize={data.pageSize}
                total={data.total}
                onPage={setPage}
              />
            </>
          ))}
      </Card>
    </>
  );
}
