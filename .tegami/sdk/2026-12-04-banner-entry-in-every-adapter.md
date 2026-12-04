---
packages:
  "group:sdk": patch
---

### The banner appears at once on first paint in every web SDK

React's banner already skipped its entrance animation when it showed with the first paint (server HTML or a fast load), and faded in only when it arrived later. The Vue, Nuxt, Svelte, Angular, Astro and browser SDK banners now do the same: they mark the banner `data-entry="immediate"` or `data-entry="late"`, so a server-rendered banner no longer fades in on every page load.
