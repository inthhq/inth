---
packages:
  "group:sdk": patch
---

### Check consent at server first paint with `has()`

The result of `resolveFirstPaint()` now has a `has(target)` method. Pass a purpose, a `{ service }` the policy declares, or a `{ service, operation }` to find out whether it is allowed at first paint:

```ts
const paint = await resolveFirstPaint(options);

if (paint.has("analytics")) {
  // render the analytics tag on the server
}
```

To check a serialized `FirstPaintPayload`, such as one passed from a server loader to the page, use `firstPaintHas(paintOrPayload, target)`. It accepts a `FirstPaint` or a `FirstPaintPayload`. Import it from `@inth/sdk/session`, `@inth/react/server`, `@inth/react/engine`, `@inth/nextjs/server`, `@inth/nextjs/pages`, `@inth/tanstack-start/server`, `@inth/astro/server`, `@inth/svelte/kit`, `@inth/vue/engine`, `@inth/nuxt/engine`, or `@inth/angular`.

Services declared only in code, and IAB TCF vendor checks, stay closed until the browser session runs.
