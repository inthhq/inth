---
packages:
  "@inth/react-native": patch
---

### Android: IAB settings come from the policy's adapter

Under a policy from `/v1/consent/init`, the Android core built TC Strings from `NativeConfig.iab` alone, and refused IAB saves with `iab-unavailable` when the app set no `NativeConfig.iab`. It now reads the CMP ID, CMP version, publisher country, consent screen, consent language, custom purpose count and publisher restrictions from the policy's `iab-tcf` adapter, as the Swift core and the web do. `NativeConfig.iab` fills only the settings the adapter leaves out. The `IABTCF_CmpSdkID` and `IABTCF_CmpSdkVersion` rows follow the same settings.

When a refresh changes these settings without a new vendor list, a saved decision follows them: new publisher restrictions ask the person again, and other settings re-encode the TC String with the same choices.
