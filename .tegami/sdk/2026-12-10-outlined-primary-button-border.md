---
packages:
  "group:sdk": patch
---

### Draw outlined primary buttons with one primary-colour border

An outlined (`stroke`) primary button now draws its 1px border in the primary colour. Before, it kept the grey base border and drew a 1px primary-colour ring inside it, so the edge looked like a blue outline with a grey halo. The button keeps the same size, and the focus ring and the forced-colours outline do not change.

A site that sets `--button-shadow-primary` or `--button-shadow-primary-dark` still replaces the button's shadow. The default value no longer includes the inset ring.
