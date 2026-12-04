---
packages:
  "group:sdk": patch
---

### Astro's deferred banner keeps an Accept or Reject tapped while the page loads

`<ConsentBannerDeferred />` renders the banner in a server island, which Astro inserts after the page loads. An Accept or Reject tapped on it before the Inth client had started did nothing, and the banner stayed open. The island now holds the tap, as `<ConsentBanner />` does, and the client records it once it starts.
