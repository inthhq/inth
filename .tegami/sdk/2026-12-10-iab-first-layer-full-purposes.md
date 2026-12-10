---
packages:
  "group:sdk": patch
---

### Show all IAB TCF purposes, stacks, and special features on the first layer

Stock IAB TCF web banners across React, Next.js, TanStack Start, Vue, Nuxt, Svelte, Solid, Angular, Astro, and `@inth/sdk` now pass `maxItems: Number.POSITIVE_INFINITY` to `resolveIABBannerSummary`, so every declared purpose (or stack) and every special feature in use is disclosed on the initial layer without hiding items behind a "+N more" chip.
