import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  // Many backups in a row take longer than 5 seconds on a slow Windows disk.
  test: { testTimeout: 30_000, include: ["tests/**/*.test.ts"], env: { SEED_DUMMY_DATA: "false" } },
});
