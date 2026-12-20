import type { HeaderChange, HeaderMap } from "@traceback/shared";

/**
 * Headers that normally differ between two runs of the same request. Changes
 * to them are still reported, flagged as volatile, but they do not make two
 * responses "different".
 */
export const VOLATILE_HEADERS = new Set([
  "date",
  "etag",
  "last-modified",
  "expires",
  "age",
  "set-cookie",
  "x-request-id",
  "x-correlation-id",
  "x-response-time",
  "x-runtime",
  "server-timing",
  "content-length",
  "connection",
  "keep-alive",
  "transfer-encoding",
]);

export function compareHeaders(before: HeaderMap, after: HeaderMap): HeaderChange[] {
  const names = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  const changes: HeaderChange[] = [];
  for (const name of names) {
    const a = before[name];
    const b = after[name];
    const volatile = VOLATILE_HEADERS.has(name);
    if (a === undefined && b !== undefined)
      changes.push({ name, kind: "added", after: b, volatile });
    else if (a !== undefined && b === undefined)
      changes.push({ name, kind: "removed", before: a, volatile });
    else if (a !== b) changes.push({ name, kind: "changed", before: a, after: b, volatile });
  }
  return changes;
}
