import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { TracebackStore } from "@traceback/core";
import { createApp } from "./app.js";
import type { ServerConfig } from "./config.js";

export interface RunningServer {
  server: Server;
  store: TracebackStore;
  url: string;
  close(): Promise<void>;
}

/** Opens the database and starts listening. */
export async function startServer(config: ServerConfig): Promise<RunningServer> {
  const store = new TracebackStore(config.dbPath);
  const app = createApp(store, config);
  const server = await new Promise<Server>((resolve, reject) => {
    const s = app.listen(config.port, config.host, () => resolve(s));
    s.once("error", reject);
  }).catch((error: unknown) => {
    store.close();
    throw error;
  });

  const { port } = server.address() as AddressInfo;
  const displayHost = config.host === "0.0.0.0" || config.host === "::" ? "localhost" : config.host;
  const hostForUrl = displayHost.includes(":") ? `[${displayHost}]` : displayHost;
  // Never replay into the TraceBack server itself.
  config.replay.blockedOrigins.push(`http://${hostForUrl}:${port}`, `http://localhost:${port}`);

  return {
    server,
    store,
    url: `http://${hostForUrl}:${port}`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          store.close();
          resolve();
        });
      }),
  };
}
