---
packages:
  "group:mobile": patch
---

### Report a failed Android consent write

Android checks that the store acknowledged the consent queue before reporting a successful save. A failed grant stays out of the queue. A failed withdrawal continues to restrict processing in memory. Custom stores must implement writeDurably to confirm saves.
