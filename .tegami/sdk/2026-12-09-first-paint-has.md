---
packages:
  "group:sdk": minor
---

### Add `FirstPaint.has()` and make `firstPaintHas()` public

Server code that resolves first paint can now check a purpose, policy-declared `{ service }`, or `{ service, operation }` directly with `paint.has(target)` on the result of `resolveFirstPaint()`, or with `firstPaintHas(paintOrPayload, target)` on either a `FirstPaint` or a serialized `FirstPaintPayload`. `firstPaintHas` is now public without `@internal`, narrowed to `(FirstPaint | FirstPaintPayload, HasTarget)`, and re-exported from `@inth/sdk/session`, `@inth/react/server`, `@inth/react/engine`, `@inth/nextjs/server`, `@inth/nextjs/pages`, `@inth/tanstack-start/server`, `@inth/astro/server`, `@inth/svelte/kit`, `@inth/vue/engine`, `@inth/nuxt/engine`, and `@inth/angular`.
