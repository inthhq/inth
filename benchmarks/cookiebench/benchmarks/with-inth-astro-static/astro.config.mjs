import inth, { hosted } from "@inth/astro";
import { defineConfig } from "astro/config";

export default defineConfig({
  integrations: [
    inth({
      consentCategories: ["necessary", "analytics", "marketing"],
      mode: hosted(),
      projectUrl: "http://127.0.0.1:4504",
      requireUIIntegration: false,
    }),
  ],
  output: "static",
});
