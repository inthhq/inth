---
packages:
  "group:mobile": patch
---

### Keep Android dry-run choices separate

Debug builds fetch the hosted policy and store test choices separately. A dry run cannot send consent commands, clear a real queued refusal, or replace it with a test grant.
