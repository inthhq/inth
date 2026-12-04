---
packages:
  "group:sdk": patch
---

### Astro keeps the privacy links at the foot of the page while settings are open

The required privacy links move to the top of the page only while a first layer is on screen, so they don't cover it. In Astro they also moved up when someone reopened their settings from a page link. They now stay at the foot of the page, as in React, Vue, Svelte and Angular.
