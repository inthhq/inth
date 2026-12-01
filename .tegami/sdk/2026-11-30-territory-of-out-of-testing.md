---
packages:
  "group:sdk": patch
---

### Keep the testing transport out of Nuxt's engine chunk

`@inth/nuxt` no longer ships the code behind `testing()` to the browser. The Vue runtime imported a small territory helper from `@inth/sdk/testing`, so Vite put the testing transport, the policy compiler and every stock translation in the engine chunk every Nuxt page loads, about 275 KB decoded. That code now loads with `import()` only when a page uses testing mode. `@inth/vue` apps without Nuxt also drop about 1.6 KB of testing policy data.

`territoryOf` is now exported from `@inth/sdk/session`. `@inth/sdk/testing` still exports it.
