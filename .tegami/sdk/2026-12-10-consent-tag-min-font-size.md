---
packages:
  "group:sdk": patch
---

### Set the "Consent by" tag in 12px text

The tag above the banner set its text at 11px on a desktop and 10px on a phone. It is now 12px on both, and stays at least 12px when a theme makes `typography.fontSize.sm` smaller. The INTH mark beside it is 15px on a phone too, as on a desktop.
