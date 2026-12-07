---
packages:
  "@inth/react-native": patch
---

### React Native: the native "Consent by" tag follows the Inth backend

The SwiftUI consent screens now draw the "Consent by" tag from the `branding` the Inth backend sends in `/init`, as the web does. `none` hides the tag, `c15t` shows the c15t mark, and anything else shows the Inth mark. An `/init` without `branding` keeps the last value.

The app can no longer hide or rename the tag on iOS. The Swift `ConsentTheme.showsBranding` and `ConsentTheme.branding` fields and the `com.inth.consent.branding`, `brandingProvider`, `brandingName` and `brandingMark` Info.plist keys are removed; the Expo plugin's `theme.branding` option has no effect on iOS. To hide the tag, change the branding setting of your Inth project.

The snapshot has a new optional field, `branding`, with the value from `/init`. It is absent until an `/init` sends one.
