---
packages:
  "group:sdk": patch
---

### Translate the last fixed labels in the IAB preference panel

The IAB TCF banner and preference panel no longer show English to visitors in other languages. These labels now follow the active language in React, Vue, Svelte, Solid and Angular:

- "Always on" on locked purposes and in the essential functions header
- The empty vendor search, which now reads "No vendors found matching …" and names the search term
- The accessible name of each vendor and Google ad tech provider switch ("Consent for …")
- The fallback names of a purpose or data category the vendor list does not describe
- The message and Retry button shown when the preference panel fails to load (React)

Every built-in language has the new copy. If you pass your own IAB translations, you can override these keys: `iab.common.alwaysOn`, `iab.common.loadError`, `iab.common.retry`, and `iab.preferenceCenter.vendorList.consentFor`, `purposeFallback`, `dataCategoryFallback` and `noVendorsFound`.
