import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ActivityBucket } from "@traceback/shared";
import { cx } from "./ui";

interface Row {
  start: string;
  label: string;
  ok: number;
  failed: number;
}

const SERIES = [
  { key: "ok", name: "Successful", color: "var(--series-ok)" },
  { key: "failed", name: "Failed", color: "var(--series-failed)" },
] as const;

function bucketLabel(iso: string, multiDay: boolean): string {
  const date = new Date(iso);
  const time = date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  return multiDay ? `${date.toLocaleDateString(undefined, { weekday: "short" })} ${time}` : time;
}

/** Requests per hour, split into successful and failed (status ≥ 400 or no response). */
export function ActivityChart({ activity }: { activity: ActivityBucket[] }) {
  const [asTable, setAsTable] = useState(false);
  const multiDay = activity.length > 24;
  const rows: Row[] = activity.map((b) => ({
    start: b.start,
    label: bucketLabel(b.start, multiDay),
    ok: b.requests - b.errors,
    failed: b.errors,
  }));
  const total = rows.reduce((sum, r) => sum + r.ok + r.failed, 0);

  return (
    <div>
      <div className="flex items-center justify-between px-4 pt-3 text-xs text-zinc-400">
        <div className="flex items-center gap-4" aria-hidden={asTable}>
          {SERIES.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm" style={{ background: s.color }} />
              {s.name}
            </span>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setAsTable(!asTable)}
          className="rounded px-2 py-1 hover:bg-zinc-800 hover:text-zinc-200"
        >
          {asTable ? "Show chart" : "Show table"}
        </button>
      </div>
      {asTable ? (
        <ActivityTable rows={rows} />
      ) : total === 0 ? (
        <p className="flex h-56 items-center justify-center text-sm text-zinc-500">
          No requests recorded in this period.
        </p>
      ) : (
        <div
          className="h-56 px-2 pt-2 pb-1"
          role="img"
          aria-label={`Requests per hour; ${total} in total`}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={rows}
              margin={{ top: 8, right: 12, bottom: 0, left: -12 }}
              barCategoryGap={2}
            >
              <CartesianGrid vertical={false} stroke="#27272a" />
              <XAxis
                dataKey="label"
                tick={{ fill: "#a1a1aa", fontSize: 11 }}
                tickLine={false}
                axisLine={{ stroke: "#3f3f46" }}
                minTickGap={24}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: "#a1a1aa", fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                width={44}
              />
              <Tooltip
                cursor={{ fill: "#ffffff", fillOpacity: 0.04 }}
                content={({ active, payload, label }) => {
                  if (!active || !payload?.length) return null;
                  return (
                    <div className="rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs shadow-xl">
                      <p className="mb-1 text-zinc-400">{label}</p>
                      {SERIES.map((s) => {
                        const item = payload.find((p) => p.dataKey === s.key);
                        return (
                          <p key={s.key} className="flex items-center gap-2 text-zinc-200">
                            <span className="size-2 rounded-sm" style={{ background: s.color }} />
                            {s.name}
                            <span className="ml-auto pl-4 font-mono tabular-nums">
                              {String(item?.value ?? 0)}
                            </span>
                          </p>
                        );
                      })}
                    </div>
                  );
                }}
              />
              {SERIES.map((s, i) => (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  name={s.name}
                  stackId="requests"
                  fill={s.color}
                  stroke="var(--chart-surface)"
                  strokeWidth={1}
                  radius={i === SERIES.length - 1 ? [4, 4, 0, 0] : 0}
                  maxBarSize={28}
                  className="chart-bar"
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

function ActivityTable({ rows }: { rows: Row[] }) {
  const active = rows.filter((r) => r.ok + r.failed > 0);
  if (active.length === 0) {
    return (
      <p className="px-4 py-8 text-center text-sm text-zinc-500">
        No requests recorded in this period.
      </p>
    );
  }
  return (
    <div className="max-h-56 overflow-auto px-4 py-2">
      <table className="w-full text-left text-[13px]">
        <thead className="text-xs text-zinc-500">
          <tr>
            <th className="py-1 font-medium">Hour</th>
            <th className="py-1 text-right font-medium">Successful</th>
            <th className="py-1 text-right font-medium">Failed</th>
          </tr>
        </thead>
        <tbody className="font-mono tabular-nums">
          {active.map((r) => (
            <tr key={r.start} className="border-t border-zinc-800/60">
              <td className="py-1 font-sans text-zinc-300">{r.label}</td>
              <td className="py-1 text-right text-zinc-200">{r.ok}</td>
              <td
                className={cx("py-1 text-right", r.failed > 0 ? "text-rose-300" : "text-zinc-500")}
              >
                {r.failed}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
