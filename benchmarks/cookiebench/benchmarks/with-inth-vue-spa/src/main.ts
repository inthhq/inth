import { hosted, inth } from "@inth/vue";
import { createApp } from "vue";

import App from "./app.vue";

createApp(App)
  .use(inth, {
    consentCategories: ["necessary", "analytics", "marketing"],
    mode: hosted(),
  })
  .mount("#app");
