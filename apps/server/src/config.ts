import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { DEFAULT_DB_PATH, DEFAULT_MAX_BODY_BYTES, DEFAULT_REPLAY_POLICY } from "@traceback/core";
import type { ReplayPolicy } from "@traceback/core";

export interface ServerConfig {
  host: string;
  port: number;
  dbPath: string;
  /** Bearer token required by every /api route except /api/health. */
  token: string;
  tokenGenerated: boolean;
  /** Hostnames accepted in the Host header (protects against DNS rebinding). */
  allowedHostHeaders: string[];
  replay: ReplayPolicy;
  /** Built dashboard to serve, or null to serve the API only. */
  dashboardDir: string | null;
  /** Maximum JSON body accepted by the API. */
  maxRequestBytes: number;
}

const list = (value: string | undefined) =>
  (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

const positiveInt = (fallback: number) => z.coerce.number().int().positive().default(fallback);

const envSchema = z.object({
  TRACEBACK_HOST: z.string().min(1).default("127.0.0.1"),
  TRACEBACK_PORT: z.coerce.number().int().min(0).max(65535).default(4319),
  TRACEBACK_DB: z.string().min(1).default(DEFAULT_DB_PATH),
  TRACEBACK_TOKEN: z
    .string()
    .min(16, "TRACEBACK_TOKEN must be at least 16 characters long")
    .optional(),
  TRACEBACK_ALLOWED_HOSTS: z.string().optional(),
  TRACEBACK_REPLAY_ALLOWED_HOSTS: z.string().optional(),
  TRACEBACK_REPLAY_TARGET: z.url({ protocol: /^https?$/ }).optional(),
  TRACEBACK_REPLAY_TIMEOUT_MS: positiveInt(DEFAULT_REPLAY_POLICY.defaultTimeoutMs),
  TRACEBACK_REPLAY_MAX_TIMEOUT_MS: positiveInt(DEFAULT_REPLAY_POLICY.maxTimeoutMs),
  TRACEBACK_MAX_BODY_BYTES: positiveInt(DEFAULT_MAX_BODY_BYTES),
  TRACEBACK_DASHBOARD_DIR: z.string().optional(),
});

/** The dashboard build that ships next to the server in this repository. */
const BUNDLED_DASHBOARD = fileURLToPath(new URL("../../dashboard/dist", import.meta.url));

export interface ConfigOverrides {
  host?: string;
  port?: number;
  dbPath?: string;
}

/** Reads the server configuration from environment variables (empty values count as unset). */
export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  overrides: ConfigOverrides = {},
): ServerConfig {
  const cleaned = Object.fromEntries(
    Object.entries(env).filter(([key, value]) => key.startsWith("TRACEBACK_") && value !== ""),
  );
  const parsed = envSchema.safeParse(cleaned);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid TraceBack configuration:\n${problems.join("\n")}`);
  }
  const e = parsed.data;
  const host = overrides.host ?? e.TRACEBACK_HOST;
  const timeout = Math.min(e.TRACEBACK_REPLAY_TIMEOUT_MS, e.TRACEBACK_REPLAY_MAX_TIMEOUT_MS);
  const replayHosts = list(e.TRACEBACK_REPLAY_ALLOWED_HOSTS);
  const dashboardDir = e.TRACEBACK_DASHBOARD_DIR ?? BUNDLED_DASHBOARD;

  return {
    host,
    port: overrides.port ?? e.TRACEBACK_PORT,
    dbPath: overrides.dbPath ?? e.TRACEBACK_DB,
    token: e.TRACEBACK_TOKEN ?? randomBytes(24).toString("base64url"),
    tokenGenerated: e.TRACEBACK_TOKEN === undefined,
    allowedHostHeaders: [
      "localhost",
      "127.0.0.1",
      "::1",
      ...(host === "0.0.0.0" || host === "::" ? [] : [host]),
      ...list(e.TRACEBACK_ALLOWED_HOSTS),
    ].map((h) => h.toLowerCase()),
    replay: {
      ...DEFAULT_REPLAY_POLICY,
      allowedHosts: replayHosts.length > 0 ? replayHosts : DEFAULT_REPLAY_POLICY.allowedHosts,
      defaultTargetUrl: e.TRACEBACK_REPLAY_TARGET ?? null,
      defaultTimeoutMs: timeout,
      maxTimeoutMs: e.TRACEBACK_REPLAY_MAX_TIMEOUT_MS,
      maxResponseBytes: e.TRACEBACK_MAX_BODY_BYTES,
      blockedOrigins: [],
    },
    dashboardDir: existsSync(dashboardDir) ? dashboardDir : null,
    maxRequestBytes: 2 * 1024 * 1024,
  };
}
