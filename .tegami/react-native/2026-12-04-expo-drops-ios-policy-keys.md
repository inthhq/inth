---
packages:
  "@inth/react-native": patch
---

### Expo: prebuild removes the iOS policy keys whatever they hold

The iOS bridge no longer starts with `com.inth.policy.rules` or `com.inth.policy.resource` in `Info.plist`. Prebuild used to remove those keys only when they held the file name the plugin wrote, so a value the app set itself kept iOS from starting. Prebuild now removes both keys whatever their value. The refusal of `policy`, `policyResource` and `bundleManifest` now names iOS as well as Android.
