---
packages:
  "@inth/react-native": patch
---

### Android: the consent screens draw the policy's appearance

The Compose consent screens now draw a policy's `appearance` as the web does. The palette's `button`, `surface`, `text` and `textMuted` color the screens, `buttonRadius` and `radius` round the buttons and the card, and `buttonStyle` and `emphasis` pick the first layer's button looks: Accept, Reject and a notice's acknowledgement wear the style, Customize stays quiet, and `emphasis: 'accept'` makes Reject quiet too.

A `ConsentTheme` field you set in code or in the manifest still wins, field by field. A field set to exactly its stock value counts as unset and takes the policy's. Without an `appearance` the screens look as before.

The contract-2 screen payload takes an optional `appearance` key, the policy's `presentation.appearance`. The Kotlin session fills it; a React Native host that leaves it out gets the stock look.
