import { consentManifest } from "@inth/vue/vite";
import vue from "@vitejs/plugin-vue";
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
    vue(),
    consentManifest({ projectUrl: "http://127.0.0.1:4512" }),
  ],
});
