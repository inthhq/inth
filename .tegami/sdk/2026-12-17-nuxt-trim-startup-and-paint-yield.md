---
packages:
  "group:sdk": patch
---

### Trim Nuxt startup imports, strip duplicate SSR payload state, and yield one paint frame before loading the deferred engine

`@inth/nuxt` now keeps `color-scheme`, `toClientPolicy`, `vocabulary`, `save-iab`, `plain-scripts`, and `defu` out of its deferred client startup path, removes `global: true` from auto-imported component registrations, strips unused React-only `payload.surface` data from `__NUXT_DATA__`, and yields one paint frame (`requestAnimationFrame` + macrotask) after priority images load before starting the deferred engine's dynamic-import preload loop so Chrome paints the LCP image without main-thread contention.
