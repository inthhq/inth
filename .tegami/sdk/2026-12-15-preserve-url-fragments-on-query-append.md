---
packages:
  "group:sdk": patch
---

### Preserve URL fragments when appending consent query parameters

Cross-origin consent init requests and Google Additional Consent provider list requests now insert query parameters before any `#fragment`, so SDK identity and filter parameters are always sent to the server.
