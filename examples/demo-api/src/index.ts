import { createDemoApp } from "./app.js";

const port = Number(process.env.PORT ?? 3000);
const host = process.env.DEMO_HOST ?? "127.0.0.1";

const { app, recorder } = createDemoApp();
const server = app.listen(port, host, () => {
  console.log(`Demo API listening on http://${host === "0.0.0.0" ? "localhost" : host}:${port}`);
  console.log(
    recorder.store
      ? `Recording to ${recorder.store.path}`
      : "Recording is disabled (set TRACEBACK_ENABLED=true to enable it).",
  );
});

function shutdown() {
  server.close(() => {
    recorder.close();
    process.exit(0);
  });
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
