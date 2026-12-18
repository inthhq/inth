---
packages:
  "group:sdk": patch
---

### Save choices on late-loading Astro banners

On cached Astro pages, Accept all and Reject all now save the visitor’s choice even when the `<ConsentBannerDeferred />` server island arrives after the consent client starts.
