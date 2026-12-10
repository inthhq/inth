---
packages:
  "group:sdk": patch
---

### Match IAB TCF storage disclosure and cookie lifetime to policy consentMax

The IAB TCF preference-center footer notice (`iab.preferenceCenter.footer.consentStorage`) now uses a `{days}` placeholder across all 53 locales and fills it from the resolved policy's `consentMax` duration in whole days (for example, 365 days for `P365D` or 180 days for `P180D`) across React, Vue, Svelte, Solid, Angular, Astro, and browser UIs, falling back to 395 days only when the policy sets no `consentMax`.

`writeStoredTCString`, `syncStoredAdditionalConsent`, and `createCMPApi`'s `saveToStorage` now cap the `euconsent-v2` and `addtl_consent` cookie `max-age` at the same policy `consentMax` duration, keeping 395 days only when no `consentMax` is set.
