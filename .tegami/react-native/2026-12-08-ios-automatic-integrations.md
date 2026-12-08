---
packages:
  "@inth/react-native": patch
---

### iOS: connect vendor SDKs with configuration alone

Set `automaticIntegrations` on `InthAppleConfiguration`, or list ids in the `com.inth.integrations` `Info.plist` array, to connect Firebase Analytics, AppsFlyer, Adjust, Branch or Singular with no app code. A missing or unsupported vendor SDK logs a warning and connects nothing. The default is empty, so existing apps don't change.
