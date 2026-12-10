---
packages:
  "@inth/react-native": patch
  "@inth/nitro-ui": patch
---

### Apply contrast guard to all Android bare text actions

`EnvelopeLinkButton`, the IAB first-layer inline partners link, `FailureRow` ("Try again"), `SaveInBar`, the IAB purpose filter chip, `AlertDialog` discard/opt-in confirmation buttons, and the unavailable "Try again" action in `inth-consent-ui` now use `theme.linkInk` / `theme.linkInkOn(theme.colors.surface)` so every bare text action reaches at least 4.5:1 contrast even when a policy palette uses a pale light or dark button colour.
