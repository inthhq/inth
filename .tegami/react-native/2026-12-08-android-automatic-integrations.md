---
packages:
  "@inth/react-native": minor
---

### Android and Expo: connect vendor SDKs with configuration alone

Firebase Analytics, AppsFlyer, Adjust, Branch and Singular can follow consent with no app code. List their ids in the `com.inth.INTEGRATIONS` meta-data, `NativeConfig.automaticIntegrations`, or the Expo plugin's new `integrations` option. A missing or unsupported vendor SDK logs a warning and is skipped. Singular also needs `com.inth.SINGULAR_SDK_KEY` and `com.inth.SINGULAR_SDK_SECRET`.
