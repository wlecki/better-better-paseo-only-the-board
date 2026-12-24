import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    maxWorkers: 4,
    testTimeout: 30_000,
    hookTimeout: 30_000,
    setupFiles: ["test/unit/helpers/no-node-web-storage.ts", "test/unit/helpers/forget-carried.ts"],
    include: ["test/unit/**/*.test.ts", "test/unit/**/*.test.tsx"],
  },
});
