---
packages:
  "group:sdk": patch
---

### Load scripts the registry signs with non-expiring signatures

`experimentalScriptRegistry` now verifies Inth's `inth-script-registry-v3` release signatures, which have no `expiresAt` and don't expire. Before, the SDK read them as malformed and loaded those scripts from neither the registry nor the vendor. A build-time manifest snapshot now keeps loading its scripts for as long as it lives. Expiring `inth-script-registry-v2` signatures still verify until they expire.
