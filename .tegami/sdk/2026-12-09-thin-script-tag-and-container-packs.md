---
packages:
  "group:sdk": patch
---

### Split the script tag into a thin boot shell and per-container packs

`inth.js` and `inth.hosted.js` now ship as a 15.4 KiB brotli boot shell with separate per-container stylesheets (`inth.card.js`, `inth.strip.js`, `inth.pill.js`, and `inth.drawer.js`), moving the full consent engine into `inth.engine.js` to load on demand when a visitor interacts, opens Customize, or hits a feature outside the stock first-layer choice banner. Returning visitors resolve synchronously from `localStorage` with zero network requests, and the shell consumes pre-attached init data and prepended container parts so a single script response can render the first-layer prompt.
