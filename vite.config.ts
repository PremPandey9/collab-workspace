import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/*
 * The demo is a separate Vite app in demo/ so it never touches
 * Prem's frontend/ Kanban app. It exists only to run and screenshot
 * the virtualized grid against 1,000 seeded tasks.
 */
export default defineConfig({
  plugins: [react()],
  root: "demo",
  build: {
    outDir: "../dist-demo",
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
