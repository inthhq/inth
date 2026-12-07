---
packages:
  "@inth/react-native": patch
---

### React Native: `PrivacyChoicesLink` and `OptOutConfirmation`

`PrivacyChoicesLink` is a row for your app's settings list, as on SwiftUI and Compose: the policy decides whether it shows and what it says, and the California privacy options icon follows the title. The whole row is pressable and at least 44 tall. `useOptOut()` now opens the opt-out confirmation once the opt-out is honored, with the receipt (status, when it was recorded, its reference) and Done and Manage preferences. `ConsentBanner` draws it; an app without the banner mounts `OptOutConfirmation`.

`useOptOut()`, `useOptOutState()` and `useOptIn()` now answer under `<InthProvider session>` too, from the session's right links as web does, with the same shapes as on the native core.
