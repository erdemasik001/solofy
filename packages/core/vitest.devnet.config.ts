import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["test-devnet/**/*.test.ts"], testTimeout: 90_000, fileParallelism: false },
});
