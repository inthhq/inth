---
packages:
  "@inth/react-native": patch
---

### React Native: the native IAB first layer folds open

Under an IAB TCF policy, the SwiftUI first layer is now one folding banner, as the web's `IABConsentBanner`. Customize no longer slides Privacy Settings in from the side: settings unfold in place under the first layer's title, with Reject All, Accept All and Save in the footer. Back folds them closed again. With Reduce Motion on, it fades.

Privacy Settings opened later from the app, and the first layer under other policies, are unchanged.
