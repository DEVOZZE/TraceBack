import { useNavigate } from "react-router";
import type { RecordingSummary } from "@traceback/shared";
import { formatDuration, formatRelative, formatTimestamp } from "../lib/format";
import { MethodBadge, StatusBadge } from "./ui";

export function RecordingTable({ recordings }: { recordings: RecordingSummary[] }) {
  const navigate = useNavigate();
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-xs text-zinc-500">
          <tr className="border-b border-zinc-800">
            <th className="px-4 py-2 font-medium">Method</th>
            <th className="px-4 py-2 font-medium">Path</th>
            <th className="px-4 py-2 font-medium">Status</th>
            <th className="px-4 py-2 text-right font-medium">Duration</th>
            <th className="px-4 py-2 font-medium">Recorded</th>
            <th className="px-4 py-2 text-right font-medium">Replays</th>
          </tr>
        </thead>
        <tbody>
          {recordings.map((r) => (
            <tr
              key={r.id}
              onClick={() => navigate(`/recordings/${r.id}`)}
              className="cursor-pointer border-b border-zinc-800/60 last:border-0 hover:bg-zinc-800/40"
            >
              <td className="px-4 py-2">
                <MethodBadge method={r.method} />
              </td>
              <td className="max-w-md px-4 py-2">
                {/* A real link keeps keyboard navigation and "open in new tab" working. */}
                <a
                  href={`/recordings/${r.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(`/recordings/${r.id}`);
                  }}
                  className="block truncate font-mono text-[13px] text-zinc-200 hover:text-white"
                  title={r.url}
                >
                  {r.url}
                </a>
              </td>
              <td className="px-4 py-2">
                <StatusBadge status={r.statusCode} completed={r.completed} />
              </td>
              <td className="px-4 py-2 text-right font-mono text-[13px] text-zinc-300 tabular-nums">
                {formatDuration(r.durationMs)}
              </td>
              <td
                className="px-4 py-2 whitespace-nowrap text-zinc-400"
                title={formatTimestamp(r.startedAt)}
              >
                {formatRelative(r.startedAt)}
              </td>
              <td className="px-4 py-2 text-right text-zinc-400 tabular-nums">
                {r.replayCount || "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
