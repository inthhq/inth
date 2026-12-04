---
packages:
  "group:sdk": patch
---

### Privacy settings stay open after an early Accept or Reject

On a server-rendered page, an Accept or Reject tapped before the consent session started is recorded once it starts. A visitor who opened Privacy settings in that window saw the dialog close again as the tap was recorded, or never saw it open. The dialog now stays open.
