---
packages:
  "group:inth": patch
---

### Fall back to anonymous setup in `inth init` when the credential store is unavailable

On headless Linux systems without a reachable D-Bus session bus, `libsecret`, or a running Secret Service, `inth init` now falls back to anonymous sandbox setup instead of failing with `credential_store_unavailable`.
