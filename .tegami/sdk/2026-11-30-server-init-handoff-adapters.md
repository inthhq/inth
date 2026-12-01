---
packages:
  "group:sdk": patch
---

### SvelteKit, Astro and Angular SSR reuse the server's `/init` answer on first load

A server-rendered first visit in `@inth/svelte/kit`, `@inth/astro` and `@inth/angular/ssr` now hands the browser the `/init` answer the render resolved with, and the query it asked. The browser session answers its first `/init` from it, with no request, when it asks for the same age cell, registration and language and the answer is still valid, as `@inth/nextjs` and `@inth/tanstack-start` already do. A shared or prerendered render, and `testing()` mode, hand nothing over.

SvelteKit and Angular already ship the `/init` body to the browser, so their state adds only the query, under 60 bytes. Astro's page config now carries the answer once, about 11 KB (1 KB compressed) on the starter, and the browser no longer downloads `/init`, or `/manifest` and `/wording` in `manifest()` mode.
