---
packages:
  "group:sdk": patch
---

### Load less JavaScript when a Nuxt page opens

`@inth/nuxt` defers more of the consent UI and removes duplicate data from server-rendered pages. After priority images load, the browser gets a frame to paint them before the consent engine starts loading. You can still use the built-in components by name in dynamic templates.
