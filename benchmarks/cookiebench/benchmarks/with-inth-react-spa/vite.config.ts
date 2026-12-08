import { consentManifest } from "@inth/react/build";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import { pageStylePlugin } from "./page-style-plugin.ts";

export default defineConfig({
  build: {
    assetsDir: "assets",
    emptyOutDir: true,
    outDir: "dist",
  },
  plugins: [
    pageStylePlugin(),
    react(),
    consentManifest({ projectUrl: "http://127.0.0.1:4511" }),
  ],
});
