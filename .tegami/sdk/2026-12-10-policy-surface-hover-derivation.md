---
packages:
  "group:sdk": patch
---

### Tint the footer band from a policy's own surface colour

When a policy appearance sets its own surface colour, the footer band under the buttons now takes a 3% step from that surface toward the policy's text colour. Before, it kept the stock grey (`#FAFAFA` light, `#1A1A1A` dark), which showed as a white strip under a cream card or a darker strip under a dark one. The same token draws the rings on neutral outlined buttons and the hover on accordion, switch and preference rows, so those follow the policy too.

Pages without a policy palette keep the stock colours. A site's own `--inth-surface-hover` or `colors.surfaceHover` still wins, and a site `--inth-surface` or `--inth-text` moves the band with it.
