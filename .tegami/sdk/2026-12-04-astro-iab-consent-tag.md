---
packages:
  "group:sdk": patch
---

### Astro's IAB banner draws the same "Consent by" tag as the other web SDKs

Astro's IAB banner still used the older branding tag, which sat 12px further left and stood taller than the tag on the React, Vue, Svelte and Angular IAB banners. It now uses the same tag: the words, the brand mark, and the brand's name for screen readers. It also opens inth.com in a new tab, as the others do.
