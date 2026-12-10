---
packages:
  "group:sdk": patch
---

### Ease the Pill's width when Customize opens and folds back

On screens wider than 640px, pressing Customize on the Pill narrowed it from 820px to 580px in a single frame, and folding back widened it the same way. The width now eases between the two over the same timing as the card's grow animation. With `prefers-reduced-motion: reduce` or `disableAnimation`, the width still changes at once.
