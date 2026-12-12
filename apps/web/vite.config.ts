import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Relative base: the built app runs from any folder (a static host, an artifact, a file share).
export default defineConfig({
  base: "./",
  plugins: [react()],
  resolve: { conditions: ["@prime/source", "module", "browser", "development|production"] },
  ssr: { resolve: { conditions: ["@prime/source"] } },
  build: { target: "es2022", chunkSizeWarningLimit: 900 },
  worker: { format: "es" },
  test: { testTimeout: 120_000 },
});
