---
packages:
  "group:inth": patch
---

### Pass the scripts to the generated TanStack Start server function

The TanStack Start root `inth init` writes now passes its `scripts` to `createConsentStateHandler`, so the server's banner offers the same categories as the browser's.
