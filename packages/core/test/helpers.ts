import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import type { Express } from "express";
import { TracebackStore } from "../src/database/store.js";

export function memoryStore(): TracebackStore {
  return new TracebackStore(":memory:");
}

/** Waits for the middleware's deferred batch write. */
export function nextTick(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

export async function listen(app: Express): Promise<{ server: Server; origin: string }> {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({ server, origin: `http://127.0.0.1:${port}` });
    });
  });
}

export function close(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  });
}
