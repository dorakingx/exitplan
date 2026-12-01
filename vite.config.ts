import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  define: { "process.env": {} },
  resolve: { alias: { buffer: "buffer" } },
  build: { target: "es2022", chunkSizeWarningLimit: 1500 },
  server: { port: 5173, strictPort: true },
  test: { include: ["tests/**/*.test.ts"], server: { deps: { inline: ["@pm-amm/sdk"] } } },
});
