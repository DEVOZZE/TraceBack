import { useMemo, useState } from "react";
import { FileWarning, Scissors } from "lucide-react";
import type { CapturedBody } from "@traceback/shared";
import { formatBytes } from "../lib/format";
import { JsonViewer } from "./JsonViewer";
import { CopyButton, cx } from "./ui";

function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

/** Shows a stored body as a JSON tree or raw text, with size and truncation notes. */
export function BodyView({ body }: { body: CapturedBody | null }) {
  const [raw, setRaw] = useState(false);
  const parsed = useMemo(
    () => (body?.content && !body.truncated ? parseJson(body.content) : { ok: false as const }),
    [body],
  );

  if (!body || body.encoding === "none") {
    return <p className="px-4 py-6 text-sm text-zinc-500">No body.</p>;
  }
  if (body.encoding === "omitted") {
    return (
      <p className="flex items-center gap-2 px-4 py-6 text-sm text-zinc-400">
        <FileWarning className="size-4 text-zinc-500" aria-hidden />
        Binary body ({formatBytes(body.size)}, {body.contentType ?? "unknown type"}) was not stored.
      </p>
    );
  }

  const content = body.content ?? "";
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 border-b border-zinc-800/80 px-4 py-1.5 text-xs text-zinc-500">
        <span className="font-mono">{body.contentType ?? "no content-type"}</span>
        <span>{formatBytes(body.size)}</span>
        {body.truncated && (
          <span className="inline-flex items-center gap-1 text-amber-300">
            <Scissors className="size-3" aria-hidden />
            truncated to {formatBytes(new TextEncoder().encode(content).length)}
          </span>
        )}
        <span className="ml-auto flex items-center gap-1">
          {parsed.ok && (
            <button
              type="button"
              onClick={() => setRaw(!raw)}
              className={cx(
                "rounded px-2 py-1 hover:bg-zinc-800 hover:text-zinc-200",
                raw && "text-zinc-200",
              )}
            >
              {raw ? "Tree" : "Raw"}
            </button>
          )}
          <CopyButton text={content} />
        </span>
      </div>
      {parsed.ok && !raw ? (
        <JsonViewer value={parsed.value} />
      ) : (
        <pre className="max-h-[32rem] overflow-auto p-4 font-mono text-[13px] leading-6 whitespace-pre-wrap break-all text-zinc-300">
          {content}
        </pre>
      )}
    </div>
  );
}
