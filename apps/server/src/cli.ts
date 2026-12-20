#!/usr/bin/env node
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { loadConfig } from "./config.js";
import { startServer } from "./server.js";

const HELP = `Usage: traceback serve [options]

Starts the TraceBack API and dashboard.

Options:
  --port <n>     Port to listen on (default 4319, env TRACEBACK_PORT)
  --host <host>  Interface to bind (default 127.0.0.1, env TRACEBACK_HOST)
  --db <path>    SQLite database (default ./data/traceback.db, env TRACEBACK_DB)
  -h, --help     Show this help

Other settings are read from TRACEBACK_* environment variables or a .env
file in the current directory; see .env.example.`;

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      port: { type: "string" },
      host: { type: "string" },
      db: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help || positionals[0] !== "serve") {
    console.log(HELP);
    process.exitCode = values.help ? 0 : 1;
    return;
  }
  if (existsSync(".env")) process.loadEnvFile(".env");

  const port = values.port === undefined ? undefined : Number(values.port);
  if (port !== undefined && (!Number.isInteger(port) || port < 0 || port > 65535)) {
    throw new Error(`Invalid port "${values.port}".`);
  }
  const config = loadConfig(process.env, { port, host: values.host, dbPath: values.db });
  const running = await startServer(config);

  console.log(`\nTraceBack is running\n`);
  console.log(`  Dashboard  ${running.url}/#token=${config.token}`);
  console.log(`  API        ${running.url}/api  (Authorization: Bearer <token>)`);
  console.log(`  Database   ${running.store.path}`);
  console.log(`  Replays to ${config.replay.allowedHosts.join(", ")}`);
  if (!config.dashboardDir) console.log(`\n  The dashboard is not built yet: run "npm run build".`);
  if (config.tokenGenerated) {
    console.log(`\n  A new access token was generated. Set TRACEBACK_TOKEN to keep it stable.`);
  }
  if (config.host === "0.0.0.0" || config.host === "::") {
    console.log(
      `\n  Warning: listening on all interfaces. Anyone with the token can use TraceBack.`,
    );
  }
  console.log("");

  const shutdown = () => {
    void running.close().then(() => process.exit(0));
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
