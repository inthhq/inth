---
packages:
  "group:sdk": patch
---

### SHA-384 Subresource Integrity on every companion script loaded by `inth.js`

Every companion file loaded dynamically by `inth.js`, `inth.hosted.js`, `inth.engine.js`, `inth.iab.js`, and `inth.headless.js` (`inth.engine.js`, `inth.session.js`, `inth.manifests.js`, `inth.agent.js`, and container style packs `inth.card.js`, `inth.strip.js`, `inth.pill.js`, `inth.drawer.js`) now carries its build-time SHA-384 `integrity` hash and `crossorigin="anonymous"`.

Sites that pin `inth.js` with Subresource Integrity now verify every transitive script loaded by the runtime through the browser's native SRI check. Preload links for `inth.session.js` include matching `integrity` and `crossorigin="anonymous"` attributes so browsers reuse the preloaded response. Self-hosted mirrors serving companion scripts cross-origin must serve the unmodified release files with `Access-Control-Allow-Origin` headers (your Inth project URL, jsDelivr, and unpkg already do).
