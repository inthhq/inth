---
packages:
  "group:sdk": patch
---

### The category list takes its height from the screen

When a visitor opens Customize on the Card, Banner, Pill, or top or bottom Drawer, the category list now grows to fit the screen. The old fixed limits were 360px for the Card and Pill and 400px for the Banner and Drawer, a little less on phones. On a 1440×900 window, the Card used to scroll its five categories behind a fade with plenty of room left above it. Now it shows all five.

On a short screen the list still scrolls, and the head and footer stay on screen. The Banner, Pill and Drawer also keep a 12–16px gap from the opposite edge of the viewport, so their tag no longer touches it.

`--consent-card-panel-height`, `--consent-bar-panel-height`, `--consent-pill-panel-height`, `--consent-drawer-panel-height` and `--consent-drawer-details-height` (above 640px) still cap the list when you set them.
