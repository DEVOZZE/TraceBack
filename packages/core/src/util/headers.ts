import type { HeaderMap } from "@traceback/shared";

type RawHeaderValue = string | number | readonly string[] | undefined;

/**
 * Flattens Node's header objects into lowercase `name -> value` strings.
 * Repeated headers are joined with ", " (Set-Cookie with "\n", since its
 * values may themselves contain commas).
 */
export function normalizeHeaders(headers: Record<string, RawHeaderValue>): HeaderMap {
  const out: HeaderMap = {};
  for (const [rawName, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    const name = rawName.toLowerCase();
    out[name] = Array.isArray(value)
      ? value.join(name === "set-cookie" ? "\n" : ", ")
      : String(value);
  }
  return out;
}

/** Converts a Fetch API `Headers` object into a HeaderMap. */
export function headersFromFetch(headers: Headers): HeaderMap {
  const out: HeaderMap = {};
  headers.forEach((value, name) => {
    out[name.toLowerCase()] = value;
  });
  const cookies = headers.getSetCookie();
  if (cookies.length > 0) out["set-cookie"] = cookies.join("\n");
  return out;
}
