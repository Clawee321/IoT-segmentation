/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Zbudowany frontend trafia do app/static/ – serwuje go FastAPI pod `/` (python -m app), bez Node.
// Tryb deweloperski: `npm run dev` (http://127.0.0.1:5173) + API na porcie 8000 (python -m app).
export default defineConfig({
  plugins: [react()],
  base: "./",
  build: { outDir: "../app/static", emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  server: { host: "127.0.0.1", proxy: { "/api": "http://127.0.0.1:8000" } },
  test: { environment: "node" },
});
