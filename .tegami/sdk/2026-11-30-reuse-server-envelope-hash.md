---
packages:
  "group:sdk": patch
---

### The browser reuses the server's envelope hash on a server-rendered first visit

A server render already builds the consent envelope it paints and hashes it. The browser session built the same envelope again for its first update and hashed it with the pure-JS SHA-256, about a quarter of that update's main-thread time on a throttled phone.

The session now takes the envelope from the page's first paint and reuses its hash when the envelope it builds has the same body, compared field by field. The hash is a function of that body alone, so a page cached across a policy, wording or SDK change, or one rendered for another state of the visitor's consent, builds a different body and is hashed as before. This applies to `@inth/nextjs`, `@inth/react`, `@inth/tanstack-start`, `@inth/vue`, `@inth/nuxt`, `@inth/svelte`, `@inth/astro` and `@inth/angular` pages that carry a server first paint.

The page payload's `surface.envelope` no longer carries a `hash` when the page shows a different first layer than the envelope was built for, such as a returning visitor whose cookie claims choices the server has not confirmed.
