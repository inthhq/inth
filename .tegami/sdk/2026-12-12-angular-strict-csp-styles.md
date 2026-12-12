---
packages:
  "group:sdk": patch
---

### Keep Angular theme styles under a strict Content Security Policy

A policy without `'unsafe-inline'` in `style-src` blocked the inline styles the Angular components set: theme slot `style` objects, the dragged trigger's position, and `display: contents` on `<inth-provider>`, `<inth-consent-widget>` and the banner wrappers. Angular now sets these through `element.style`, which CSP does not block, so client-rendered banners, dialogs and widgets keep their styles without `style-src-attr 'unsafe-inline'`.
