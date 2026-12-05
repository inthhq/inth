---
packages:
  "@inth/react-native": patch
---

### Expo: prebuild refuses `policy`, `policyResource` and `bundleManifest`

These options wrote `com.inth.POLICY_RULES` or `com.inth.POLICY_RESOURCE` into the Android manifest. The Android SDK no longer reads an embedded policy: it refuses those keys and does not start, so an app built with any of these options had no working consent on Android.

Prebuild now stops with an error that names the option. Remove it and run `expo prebuild --clean`. Policy comes from your Inth project at `projectUrl`. Prebuild also removes those two keys from an Android manifest left by an earlier prebuild, and removes the `com.inth.policy.rules` and `com.inth.policy.resource` entries it wrote into `Info.plist`.
