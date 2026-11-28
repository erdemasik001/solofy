import { defineConfig } from "vitest/config";

// Offline tests only. Tests that need devnet live in test-devnet/ (`pnpm test:devnet`).
export default defineConfig({ test: { include: ["test/**/*.test.ts"] } });
