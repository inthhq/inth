---
packages:
  "group:sdk": patch
---

### Give every consent surface the same shadow

The Card, Pill, Banner and Drawer now share one three-layer shadow. The Card used a single faint layer before, which almost disappeared in dark mode. A flush Banner or Drawer casts the same layers toward the page: up from the bottom edge, down from the top, and sideways from a side drawer.

`--consent-card-shadow`, `--consent-pill-shadow`, `--consent-bar-shadow`, `--consent-drawer-shadow` and the classic `--consent-banner-shadow` and `--consent-banner-shadow-dark` still override it. The reopened settings dialog, the content gate and the trigger keep `--inth-shadow-lg`.
