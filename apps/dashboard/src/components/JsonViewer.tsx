import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { REDACTED } from "@traceback/shared";

/** Collapsible, syntax-coloured JSON tree. Redacted values are highlighted. */
export function JsonViewer({ value }: { value: unknown }) {
  return (
    <div className="overflow-x-auto p-4 font-mono text-[13px] leading-6">
      <JsonNode value={value} depth={0} />
    </div>
  );
}

function Primitive({ value }: { value: unknown }) {
  if (value === null) return <span className="text-zinc-500">null</span>;
  if (typeof value === "string") {
    if (value === REDACTED) {
      return (
        <span
          className="rounded bg-amber-500/10 px-1 text-amber-300"
          title="Redacted before storage"
        >
          {REDACTED}
        </span>
      );
    }
    return <span className="break-all text-emerald-300">{JSON.stringify(value)}</span>;
  }
  if (typeof value === "number") return <span className="text-sky-300">{String(value)}</span>;
  if (typeof value === "boolean") return <span className="text-violet-300">{String(value)}</span>;
  return <span className="text-zinc-300">{String(value)}</span>;
}

function JsonNode({ value, depth, name }: { value: unknown; depth: number; name?: string }) {
  const isArray = Array.isArray(value);
  const isObject = value !== null && typeof value === "object";
  const entries: Array<[string, unknown]> = isObject
    ? isArray
      ? (value as unknown[]).map((v, i) => [String(i), v])
      : Object.entries(value as Record<string, unknown>)
    : [];
  const [open, setOpen] = useState(depth < 3 && entries.length <= 200);

  const label =
    name === undefined ? null : (
      <>
        <span className="text-zinc-300">{JSON.stringify(name)}</span>
        <span className="text-zinc-500">: </span>
      </>
    );

  if (!isObject) {
    return (
      <div style={{ paddingLeft: depth ? 16 : 0 }}>
        {label}
        <Primitive value={value} />
      </div>
    );
  }

  const [openBracket, closeBracket] = isArray ? ["[", "]"] : ["{", "}"];
  if (entries.length === 0) {
    return (
      <div style={{ paddingLeft: depth ? 16 : 0 }}>
        {label}
        <span className="text-zinc-500">
          {openBracket}
          {closeBracket}
        </span>
      </div>
    );
  }

  return (
    <div style={{ paddingLeft: depth ? 16 : 0 }}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="-ml-4 inline-flex items-center text-left hover:text-zinc-100"
        aria-expanded={open}
      >
        {open ? (
          <ChevronDown className="size-3.5 text-zinc-500" aria-hidden />
        ) : (
          <ChevronRight className="size-3.5 text-zinc-500" aria-hidden />
        )}
        <span>
          {label}
          <span className="text-zinc-500">{openBracket}</span>
          {!open && (
            <span className="text-zinc-500">
              {" "}
              {entries.length} {isArray ? "items" : "keys"} {closeBracket}
            </span>
          )}
        </span>
      </button>
      {open && (
        <>
          {entries.map(([key, child]) => (
            <JsonNode key={key} value={child} depth={depth + 1} name={isArray ? undefined : key} />
          ))}
          <div className="text-zinc-500">{closeBracket}</div>
        </>
      )}
    </div>
  );
}
