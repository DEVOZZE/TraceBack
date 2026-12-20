import { lazy, Suspense, useState } from "react";
import { Link } from "react-router";
import { Activity, ArrowRight, Radio } from "lucide-react";
import type { Stats } from "@traceback/shared";
import { RecordingTable } from "../components/RecordingTable";
import { Card, cx, EmptyState, ErrorState, Loading, PageHeader } from "../components/ui";
import { useApi } from "../lib/api";
import { formatDuration } from "../lib/format";

// The charting library is large; load it separately from the rest of the app.
const ActivityChart = lazy(() =>
  import("../components/ActivityChart").then((m) => ({ default: m.ActivityChart })),
);

const RANGES = [
  { hours: 24, label: "24 hours" },
  { hours: 168, label: "7 days" },
];

function StatTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 px-4 py-3">
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-zinc-50 tabular-nums">
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-zinc-500">{hint}</p>}
    </div>
  );
}

export function Overview() {
  const [hours, setHours] = useState(24);
  const { data, error, loading, reload } = useApi<Stats>(`/stats?hours=${hours}`);

  return (
    <>
      <PageHeader
        title="Overview"
        description="Recorded traffic across all of your instrumented services."
      />
      {error && <ErrorState error={error} onRetry={reload} />}
      {!data && loading && <Loading />}
      {data && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <StatTile
              label="Recordings"
              value={data.totalRecordings.toLocaleString()}
              hint="all time"
            />
            <StatTile
              label="Successful"
              value={data.successful.toLocaleString()}
              hint="status below 400"
            />
            <StatTile
              label="Failed"
              value={data.failed.toLocaleString()}
              hint="4xx, 5xx or no response"
            />
            <StatTile label="Avg duration" value={formatDuration(data.averageDurationMs)} />
            <StatTile label="Replays" value={data.totalReplays.toLocaleString()} />
          </div>

          <Card
            title={
              <span className="inline-flex items-center gap-2">
                <Activity className="size-4 text-zinc-500" aria-hidden /> Requests per hour
              </span>
            }
            actions={
              <div
                className="flex rounded-md border border-zinc-800 p-0.5 text-xs"
                role="group"
                aria-label="Time range"
              >
                {RANGES.map((r) => (
                  <button
                    key={r.hours}
                    type="button"
                    aria-pressed={hours === r.hours}
                    onClick={() => setHours(r.hours)}
                    className={cx(
                      "rounded px-2.5 py-1",
                      hours === r.hours
                        ? "bg-zinc-800 text-zinc-100"
                        : "text-zinc-400 hover:text-zinc-200",
                    )}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            }
          >
            <Suspense fallback={<div className="h-64" />}>
              <ActivityChart activity={data.activity} />
            </Suspense>
          </Card>

          <Card
            title="Recent recordings"
            actions={
              <Link
                to="/recordings"
                className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-100"
              >
                View all <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            }
          >
            {data.recent.length === 0 ? (
              <EmptyState
                icon={<Radio className="size-5" aria-hidden />}
                title="Nothing recorded yet"
              >
                Add the <code className="font-mono text-zinc-300">traceback()</code> middleware to
                an Express app and send it a request. See{" "}
                <Link to="/docs" className="text-emerald-300 hover:underline">
                  Documentation
                </Link>
                .
              </EmptyState>
            ) : (
              <RecordingTable recordings={data.recent} />
            )}
          </Card>
        </div>
      )}
    </>
  );
}
