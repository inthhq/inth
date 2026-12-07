---
packages:
  "@inth/react-native": patch
---

### Android: declare IAB custom vendors on the policy session

`NativeConfig.customVendors` takes the partners you declare under IAB TCF that are not on the Global Vendor List, as Swift's `CoreConfig.customVendors` and the web's `customVendors` IAB option do. The policy session's `/init` does not send them, so until now an Android app on the session could not list them, and Accept all granted none.
