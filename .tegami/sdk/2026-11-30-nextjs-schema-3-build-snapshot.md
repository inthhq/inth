---
packages:
  "group:sdk": patch
---

### Next.js builds bundle the schema 3 manifest

`withConsentManifest` now downloads the schema 3 consent manifest, the one the server render reads, and bundles it as the snapshot. Before, it bundled the schema 2 manifest, which the server render could not use, so each server process still downloaded the manifest at runtime. Now a production server resolves first paint from the bundled snapshot while it is valid, with no manifest request.
