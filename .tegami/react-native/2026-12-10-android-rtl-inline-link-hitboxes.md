---
packages:
  "@inth/react-native": patch
  "@inth/nitro-ui": patch
---

### Align Android inline link hit targets in right-to-left layouts

`InlineActionText` now fills the `Box` width on its `Text` and positions each line's hit target with `Modifier.align(AbsoluteAlignment.TopLeft).absoluteOffset { ... }` so inline links ("N partners" in the IAB description and "Try again" in save failure rows) land directly over their glyphs in RTL locales instead of mirroring to the opposite side.
