import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    // Tests run against the TypeScript sources, so no build is needed first.
    alias: {
      "@traceback/shared": src("./packages/shared/src/index.ts"),
      "@traceback/core": src("./packages/core/src/index.ts"),
    },
  },
  test: {
    include: [
      "packages/*/test/**/*.test.ts",
      "apps/*/test/**/*.test.ts",
      "examples/*/test/**/*.test.ts",
      "apps/dashboard/src/**/*.test.ts",
    ],
    environment: "node",
    testTimeout: 15_000,
  },
});
