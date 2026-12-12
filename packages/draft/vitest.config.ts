import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { conditions: ["@prime/source"] },
  ssr: { resolve: { conditions: ["@prime/source"] } },
  test: { testTimeout: 60_000 },
});
