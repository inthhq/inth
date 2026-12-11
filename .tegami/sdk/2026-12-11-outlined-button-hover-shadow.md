---
packages:
  "group:sdk": patch
---

### Keep the shadow on outlined buttons when you hover them

Outlined (`stroke`) buttons now keep their drop shadow on hover, in light and dark mode. Before, hover removed the shadow from primary and neutral outlined buttons, and neutral buttons also lost their inner ring. Hover still adds the 10% tint, and the focus ring still replaces the shadow when a focused button is hovered.

A site that sets `--button-shadow-primary-hover` or `--button-shadow-primary-hover-dark` still replaces the primary hover shadow. When neither is set, hover uses the resting shadow.
