import { REDACTED } from "@traceback/shared";
import type { HeaderMap } from "@traceback/shared";

export function HeadersTable({
  headers,
  empty = "No headers.",
}: {
  headers: HeaderMap;
  empty?: string;
}) {
  const entries = Object.entries(headers).sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) return <p className="px-4 py-6 text-sm text-zinc-500">{empty}</p>;
  return (
    <table className="w-full text-left font-mono text-[13px]">
      <tbody>
        {entries.map(([name, value]) => (
          <tr key={name} className="border-b border-zinc-800/60 last:border-0 align-top">
            <th scope="row" className="w-1/3 px-4 py-1.5 font-normal text-zinc-400">
              {name}
            </th>
            <td className="px-4 py-1.5 break-all whitespace-pre-wrap text-zinc-200">
              {value.includes(REDACTED) ? <span className="text-amber-300">{value}</span> : value}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
