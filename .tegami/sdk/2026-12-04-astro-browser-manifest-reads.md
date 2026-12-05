---
packages:
  "group:sdk": patch
---

Astro pages rendered once for every visitor show the banner sooner:

- `manifest({ geoUrl })` names a same-origin route that answers the visitor's `{ country, region }`. A browser that doesn't know the visitor's territory asks it alongside the manifest and resolves a regional policy itself, instead of asking `/v1/consent/init` after the manifest.
- `<ConsentScript />` preloads the manifest, the geo route when there is one, and the wording when the build's snapshot fixes its URL, on pages with no server first paint, so they load while the page's JavaScript does. The client router keeps the preloads across navigations.
- When the integration's `projectUrl` is a same-origin consent route such as `/api/inth`, `manifest({ projectUrl })` overrides only what the build and the server read. The build then downloads the manifest snapshot from the backend, and the browser stays on the route. With any other `projectUrl`, the override applies in the browser as before.
