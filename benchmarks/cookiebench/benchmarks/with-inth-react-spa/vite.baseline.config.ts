import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import { pageStylePlugin } from "./page-style-plugin.ts";

export default defineConfig({
  build: {
    assetsDir: "baseline-assets",
    emptyOutDir: false,
    outDir: "dist",
    rollupOptions: {
      input: "baseline.html",
    },
  },
  plugins: [pageStylePlugin(), react()],
});
