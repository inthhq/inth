---
packages:
  "group:sdk": patch
---

### Eliminate Svelte testing chunk leak and enable default `/init` prefetch in Vue and Svelte SPAs

- Changed the production guard in `@inth/svelte` `buildTestingContract` to a bare `process.env.NODE_ENV !== 'production'` check so Vite/Rolldown dead-code-eliminates `import("./testing")`, removing a 308 KB production `testing` chunk leak (-65.7 KB transfer / -285.8 KB decoded, -636 ms mobile banner visible, -364 ms mobile LCP).
- Enabled `initPrefetch` by default in `@inth/vue/vite` and `@inth/svelte/vite` for hosted SPAs so `GET /v1/consent/init` starts during HTML parse instead of waiting on JS execution.
- Lazy-loaded `@inth/sdk/session-manifest` in `@inth/vue` and `@inth/svelte` to match `@inth/react`.
