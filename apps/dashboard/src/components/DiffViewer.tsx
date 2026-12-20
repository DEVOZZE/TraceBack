import { useState } from "react";
import { ArrowRightLeft, Equal, Minus, Plus } from "lucide-react";
import type {
  BodyComparison,
  DiffKind,
  HeaderChange,
  JsonChange,
  TextDiffLine,
} from "@traceback/shared";
import { describeType, formatPath, isTypeChange, previewValue } from "../lib/format";
import { cx } from "./ui";

const KIND_STYLE: Record<
  DiffKind,
  { label: string; row: string; icon: typeof Plus; text: string }
> = {
  added: { label: "Added", row: "bg-emerald-500/5", icon: Plus, text: "text-emerald-300" },
  removed: { label: "Removed", row: "bg-rose-500/5", icon: Minus, text: "text-rose-300" },
  changed: {
    label: "Changed",
    row: "bg-amber-500/5",
    icon: ArrowRightLeft,
    text: "text-amber-300",
  },
};

function KindCell({ kind }: { kind: DiffKind }) {
  const style = KIND_STYLE[kind];
  const Icon = style.icon;
  return (
    <span className={cx("inline-flex items-center gap-1.5 text-xs font-medium", style.text)}>
      <Icon className="size-3.5" aria-hidden />
      {style.label}
    </span>
  );
}

function JsonChanges({
  changes,
  truncated,
  total,
}: {
  changes: JsonChange[];
  truncated: boolean;
  total: number;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-[13px]">
        <thead className="text-xs text-zinc-500">
          <tr className="border-b border-zinc-800">
            <th className="px-4 py-2 font-medium">Change</th>
            <th className="px-4 py-2 font-medium">Path</th>
            <th className="px-4 py-2 font-medium">Original</th>
            <th className="px-4 py-2 font-medium">Replay</th>
          </tr>
        </thead>
        <tbody className="font-mono">
          {changes.map((change, i) => (
            <tr
              key={i}
              className={cx(
                "border-b border-zinc-800/60 align-top last:border-0",
                KIND_STYLE[change.kind].row,
              )}
            >
              <td className="px-4 py-1.5 font-sans whitespace-nowrap">
                <KindCell kind={change.kind} />
              </td>
              <td className="px-4 py-1.5 whitespace-nowrap text-zinc-200">
                {formatPath(change.path)}
                {change.kind === "changed" && isTypeChange(change.before, change.after) && (
                  <span className="mt-0.5 block font-sans text-xs text-amber-200/80">
                    {describeType(change.before)} → {describeType(change.after)}
                  </span>
                )}
              </td>
              <td className="px-4 py-1.5 break-all text-rose-200/90">
                {change.kind === "added" ? (
                  <span className="text-zinc-600">—</span>
                ) : (
                  previewValue(change.before)
                )}
              </td>
              <td className="px-4 py-1.5 break-all text-emerald-200/90">
                {change.kind === "removed" ? (
                  <span className="text-zinc-600">—</span>
                ) : (
                  previewValue(change.after)
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {truncated && (
        <p className="border-t border-zinc-800 px-4 py-2 text-xs text-zinc-500">
          Showing the first {changes.length} of {total} changes.
        </p>
      )}
    </div>
  );
}

function TextDiff({ lines }: { lines: TextDiffLine[] }) {
  return (
    <pre className="max-h-[32rem] overflow-auto py-2 font-mono text-[13px] leading-6">
      {lines.map((line, i) =>
        line.kind === "skip" ? (
          <div key={i} className="bg-zinc-800/40 px-4 text-xs text-zinc-500 select-none">
            ⋯ {line.count} unchanged line{line.count === 1 ? "" : "s"}
          </div>
        ) : (
          <div
            key={i}
            className={cx(
              "px-4 whitespace-pre-wrap break-all",
              line.kind === "added" && "bg-emerald-500/10 text-emerald-200",
              line.kind === "removed" && "bg-rose-500/10 text-rose-200",
              line.kind === "same" && "text-zinc-400",
            )}
          >
            <span className="mr-3 inline-block w-3 text-zinc-500 select-none" aria-hidden>
              {line.kind === "added" ? "+" : line.kind === "removed" ? "−" : " "}
            </span>
            <span className="sr-only">{line.kind === "same" ? "" : `${line.kind}: `}</span>
            {line.text}
          </div>
        ),
      )}
    </pre>
  );
}

export function BodyDiff({ body }: { body: BodyComparison }) {
  const total = body.added + body.removed + body.changed;
  if (body.kind === "not_comparable") {
    return (
      <p className="px-4 py-6 text-sm text-amber-200/90">Bodies were not compared: {body.reason}</p>
    );
  }
  if (total === 0) {
    return (
      <p className="flex items-center gap-2 px-4 py-6 text-sm text-zinc-400">
        <Equal className="size-4 text-emerald-400" aria-hidden />
        {body.kind === "empty"
          ? "Both responses have an empty body."
          : "Bodies match (object key order ignored)."}
      </p>
    );
  }
  if (body.kind === "json") {
    return <JsonChanges changes={body.changes} truncated={body.changesTruncated} total={total} />;
  }
  if (body.textDiff) return <TextDiff lines={body.textDiff} />;
  return <p className="px-4 py-6 text-sm text-zinc-400">{body.reason ?? "The bodies differ."}</p>;
}

export function HeaderDiff({ changes }: { changes: HeaderChange[] }) {
  const [showVolatile, setShowVolatile] = useState(false);
  const volatileCount = changes.filter((c) => c.volatile).length;
  const visible = showVolatile ? changes : changes.filter((c) => !c.volatile);

  return (
    <div>
      {volatileCount > 0 && (
        <label className="flex items-center gap-2 border-b border-zinc-800 px-4 py-2 text-xs text-zinc-400">
          <input
            type="checkbox"
            checked={showVolatile}
            onChange={(e) => setShowVolatile(e.target.checked)}
            className="accent-emerald-500"
          />
          Show {volatileCount} change{volatileCount === 1 ? "" : "s"} to headers that normally
          differ between runs (date, etag…)
        </label>
      )}
      {visible.length === 0 ? (
        <p className="px-4 py-6 text-sm text-zinc-400">
          {changes.length === 0
            ? "Headers match."
            : "Only headers that normally vary between runs changed."}
        </p>
      ) : (
        <table className="w-full text-left text-[13px]">
          <tbody className="font-mono">
            {visible.map((change) => (
              <tr
                key={change.name}
                className={cx(
                  "border-b border-zinc-800/60 align-top last:border-0",
                  KIND_STYLE[change.kind].row,
                )}
              >
                <td className="w-28 px-4 py-1.5 font-sans whitespace-nowrap">
                  <KindCell kind={change.kind} />
                </td>
                <td className="px-4 py-1.5 text-zinc-200">
                  {change.name}
                  {change.volatile && (
                    <span className="ml-2 font-sans text-xs text-zinc-500">volatile</span>
                  )}
                </td>
                <td className="px-4 py-1.5 break-all text-rose-200/90">{change.before ?? "—"}</td>
                <td className="px-4 py-1.5 break-all text-emerald-200/90">{change.after ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
