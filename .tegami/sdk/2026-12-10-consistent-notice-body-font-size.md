---
packages:
  "group:sdk": patch
---

### One size for the notice sentence on every surface

The notice sentence now renders at `--inth-font-size-sm` (14px by default) on a 20px line on the bar, the pill and the card. Before, the bar showed it at 13.5px and the pill at 13px, so opening Customize changed its size. If you set `--consent-banner-line-height`, the sentence now uses it on every surface.

Category descriptions in the preference list are now 12px on an 18px line, still smaller than the category name. Before, they were 12.5px.
