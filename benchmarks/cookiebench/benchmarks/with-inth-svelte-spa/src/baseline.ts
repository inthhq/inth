import { mount } from "svelte";

import BaselineApp from "./baseline-app.svelte";

const target = document.querySelector("#app");
if (target) {
  mount(BaselineApp, { target });
}
