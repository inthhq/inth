---
packages:
  "group:sdk": patch
---

### Keep interactive banner UI out of Nuxt's initial client bundle

`@inth/nuxt` now separates the first-paint snapshot mapper and session stylesheet helper from the interactive surface controller, settings parts, and English fallback dictionary, and provides a lightweight synchronous first-paint surface stub until the deferred consent engine loads. Standalone privacy links and pre-engine right triggers continue to hydrate without flashing or unmounting, while reducing initial client JavaScript competing with above-the-fold images on mobile.
