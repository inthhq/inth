---
packages:
  "group:sdk": patch
---

### Require release signatures in the script registry by default

`experimentalScriptRegistry: true` now refuses a registry entry without a current Inth release signature, so the script loads neither from the registry nor from its vendor. Before, such an entry loaded on its integrity hash. Pass `experimentalScriptRegistry: { requireSignatures: false }` to keep the old behavior.
