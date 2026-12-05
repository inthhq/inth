---
packages:
  "@inth/react-native": patch
---

### React Native: the native screens draw the policy's appearance

A policy can carry `presentation.appearance`: a palette for light and dark, card and button corners, a button style and an emphasis. The web draws it; the native SwiftUI screens ignored it. Under a schema 3 policy they now draw it as the web does:

- The palette sets the surface, text, muted text and accent colours. Text on the accent is black or white, whichever reads better. A palette for one colour scheme leaves the other stock.
- `radius` sets the card corners and `buttonRadius` the button corners.
- `buttonStyle` (`filled`, `outlined` or `ghost`) applies to Accept All, Reject All and the notice's acknowledge button. Customize stays quiet: outlined, or ghost beside ghost buttons. `emphasis: 'accept'` makes Reject All quiet too.

Anything the app sets on its `ConsentTheme` still wins, field by field: a colour or radius moved off its stock value keeps the app's value. The session screen React Native hands the native screens has a new optional field, `appearance`, with the policy's value unchanged.
