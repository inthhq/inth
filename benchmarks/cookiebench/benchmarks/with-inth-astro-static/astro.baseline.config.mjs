import { defineConfig } from "astro/config";

export default defineConfig({
  build: { format: "file" },
  outDir: "./dist-baseline",
  output: "static",
  srcDir: "./baseline-src",
});
