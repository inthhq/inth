import { consentManifest } from "@inth/svelte/vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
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
    svelte(),
    ...consentManifest({ projectUrl: "http://127.0.0.1:4513" }),
  ],
});
