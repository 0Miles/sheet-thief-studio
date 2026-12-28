import { defineConfig } from "vitest/config";

// Some tests go through many random scores. The limit is for one that hangs, not for a busy machine.
export default defineConfig({ test: { testTimeout: 60_000 } });
