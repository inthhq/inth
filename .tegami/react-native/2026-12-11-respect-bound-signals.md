---
packages:
  "group:mobile": patch
---

### Respect marketing opt-outs before requesting tracking permission

On iOS the tracking prompt now reads restrictions from the active marketing gate. A signal without a matching policy binding leaves the prompt sequence unchanged.
