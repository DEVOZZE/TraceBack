import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  schema: "./packages/core/src/database/schema.ts",
  out: "./packages/core/drizzle",
});
