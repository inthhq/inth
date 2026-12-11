---
packages:
  "group:sdk": patch
---

### Translate vendor purpose counts and the "Show more partners" button

The IAB preference panel now shows how many purposes each vendor bases on consent and how many it bases on legitimate interest. The counts reflect publisher restrictions. Angular and Svelte still list special purposes and features in the expanded row.

Browser and Astro translate the "Show more partners" button. In Browser, `ui.iab.moreVendorsText` still replaces it.

All 53 language packs include `consentCount`, `legitimateInterestCount` and `showMorePartners`. You can override these messages under `iab.preferenceCenter.vendorList`.
