---
packages:
  "@inth/react-native": minor
---

### React Native: one `ConsentBanner` that folds open, IAB included

`ConsentBanner` is now the one prompt component, as on the web, SwiftUI and Compose. Customize unfolds the settings in the same card instead of opening a separate dialog, and the × folds them back.

Under an IAB TCF policy the banner draws the IAB first layer (what the partners do, how many there are, Customize, Reject All, Accept All) and unfolds into the IAB preference centre: purposes, stacks, special features and the partner list, with Google's ad tech providers (Additional Consent) listed apart, each with its privacy policy and a switch, before any save. The `{count} partners` link opens straight on the partner list. Rows come from the native core's own disclosure, so publisher restrictions apply as the native gates see them, and a save commits through the same draft as `useIAB()`.

**Breaking:** `ConsentDialog` and `ConsentIabDrawer` (with `seedConsentIabSelection` and the IAB display-model types) are no longer exported. Use `ConsentBanner` for the prompt and `ConsentPreferences` for standing preferences.
