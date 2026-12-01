---
packages:
  "group:sdk": patch
---

### TanStack Start builds bundle the schema 3 manifest

`consentManifest()` from `@inth/tanstack-start/build` now downloads the schema 3 consent manifest, the one the server render reads, and bundles it as the server's snapshot. Before, it bundled the schema 2 manifest, which the server render could not use, so each server process still downloaded the manifest at runtime. Now a production server resolves first paint from the bundled snapshot while it is valid, with no manifest request. Single-page apps that use `consentManifest()` from `@inth/sdk/build` or `@inth/react/build` still bundle the schema 2 manifest their `manifest()` reads.
