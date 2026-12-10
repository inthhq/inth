---
packages:
  "group:sdk": patch
---

### Show "Consent by" in the banner's language from first paint

The "Consent by" tag above the banner was always in English before the app loaded. On a German site it read "Consent by", then changed to "Einwilligung durch" when the app loaded. The tag now uses the banner's language from the first frame in:

- the static banner that `@inth/vue/vite` and `@inth/svelte/vite` build into `index.html`
- the first banner `inth.js` draws
- the banner from `@inth/sdk` without a framework, which `inth.js` hands over to

In right-to-left languages, such as Arabic and Hebrew, the tag is now right to left, as it is when the app has loaded. A language with no bundled translation keeps "Consent by".

`inth.js` now holds the tag's words for each bundled language. This adds about 1.3 kB gzip.
