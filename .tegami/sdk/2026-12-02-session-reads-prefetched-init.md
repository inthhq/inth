---
packages:
  "group:sdk": patch
---

### Single-page apps send one `/v1/consent/init` per page load again

- `consentManifest()` adds an inline script to `index.html` that sends `/v1/consent/init` while the bundle downloads. The default `<InthProvider options={{ projectUrl }}>` setup ignored that answer and sent a second `/init` of its own. It now uses the early answer, so a Vite React app sends one `/init` per page load and shows the banner one round trip sooner.
- The app still sends its own `/init` when the early request asked something different: another project URL, a country, region, language or GPC override, an experiment arm, or a site age. It also does so with a custom `fetch`, and for a same-origin project URL unless `initPrefetch` sets `credentials: 'omit'`.
