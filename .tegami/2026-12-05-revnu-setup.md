---
packages:
  "group:inth": patch
---

### Accept Revnu in inth init

`inth init` now accepts `revnu` as a script and writes `revnu({ siteKey: 'rk_YOUR_SITE_KEY' })` into the generated config. Before, it stopped with "Unknown script integration: revnu".
