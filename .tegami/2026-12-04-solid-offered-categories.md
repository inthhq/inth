---
packages:
  "group:inth": patch
---

### Offer only the declared categories in the generated Solid controls

The Solid consent controls `inth init` writes now list the policy's categories that the app declares or loads scripts for. They listed every category in the policy, and saving one the app does not declare was rejected.
