---
packages:
  "group:sdk": patch
---

### Save early choices on custom Angular banners

Server-rendered Angular apps now record Accept all and Reject all on custom banners even if the consent engine is still loading. If the policy changes before the engine starts, the banner asks again.
