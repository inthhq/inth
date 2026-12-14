---
packages:
  "group:sdk": patch
---

### Speed up consent checks on sites with many services

The web SDK now spends less time reading saved consent on return visits. It also checks individual service permissions faster when visitors change their choices.
