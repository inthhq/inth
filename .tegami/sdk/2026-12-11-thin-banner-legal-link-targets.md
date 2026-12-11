---
packages:
  "group:sdk": patch
---

### Legal links in the `inth.js` banner keep their `target` and `rel`

The banner that `inth.js` shows before the full SDK loads opened every legal link in a new tab with `rel="noopener noreferrer"`. It now uses each link's own `target` and `rel`, as the other banners do. A link with `target: '_self'` opens in the same tab. A link without a `target` still opens in a new tab with `rel="noopener noreferrer"`.
