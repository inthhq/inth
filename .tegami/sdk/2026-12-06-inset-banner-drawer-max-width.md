---
packages:
  "group:sdk": patch
---

### Cap inset Banner and top/bottom Drawer to max-width instead of adding inner side gutters

When `edgeStyle` is `inset`, the bottom/top Banner and top/bottom Drawer now float centred at their max-width ceiling (`--consent-bar-max-width` and `--consent-drawer-max-width`, defaulting to `960px` and overridable with any CSS length or `none`) with normal inner horizontal padding instead of stretching nearly full-width with empty side gutters inside the card. `flush` banners and drawers continue to span edge-to-edge with a centred `960px` content column.
