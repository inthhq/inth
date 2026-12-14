---
packages:
  "group:sdk": patch
---

### Hide the HTML privacy link when visitors have no choices

The browser SDK now hides `data-inth-privacy-choices` links when visitors have no settings to change or rights to exercise. Notices and signal status stay visible when required. Visitors can still reopen settings after accepting or rejecting consent.
