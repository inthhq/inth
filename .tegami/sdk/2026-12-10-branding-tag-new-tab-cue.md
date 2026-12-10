---
packages:
  "group:sdk": patch
---

### The "Consent by" tag tells screen readers that it opens a new tab

The "Consent by [Inth]" tag opens inth.com in a new tab. Screen readers now hear "Consent by Inth (opens in a new tab)" instead of "Consent by Inth", with no visual change to the tag.

The phrase is the new `common.opensInNewTab` translation, in every built-in language. Custom translation bundles that leave it out fall back to English.
