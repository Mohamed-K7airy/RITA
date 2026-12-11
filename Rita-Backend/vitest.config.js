import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    globals: false,
    testTimeout: 30000,
    hookTimeout: 60000,
    fileParallelism: false,
    include: ["tests/**/*.test.js"],
    setupFiles: ["tests/setup/envSetup.js"],
  },
});
