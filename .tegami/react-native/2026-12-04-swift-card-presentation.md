---
packages:
  "@inth/react-native": patch
---

### Swift: choose a card instead of the full page

`ConsentTheme.presentation` sets how the stock SwiftUI screens draw the first layer and the notice: `.fullPage`, the default, or `.card`, a card at the bottom of the screen over the app with the same title, text, actions and "Consent by" pill. The `Info.plist` key is `com.inth.consent.presentation`. The policy's layout settings do not apply on mobile, but its blocking rule does: a policy that blocks dims the app behind the card and has no close button; one that does not leaves the app usable and gets the close button.

`ConsentTheme.firstLayer` and `ConsentTheme.FirstLayer` are replaced by `presentation`. The retired `com.inth.consent.firstLayer` key still reads: `page` as the full page, `sheet` and `prompt` as the card.
