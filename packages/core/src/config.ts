/** Default database location, shared by the middleware and the server. */
export const DEFAULT_DB_PATH = "./data/traceback.db";

/** Default maximum number of body bytes stored per request or response. */
export const DEFAULT_MAX_BODY_BYTES = 64 * 1024;

export function envNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}
