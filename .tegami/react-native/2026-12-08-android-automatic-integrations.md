---
packages:
  "@inth/react-native": minor
---

### Android and Expo: connect vendor SDKs with configuration alone

Firebase Analytics, AppsFlyer, Adjust, Branch and Singular can now follow consent with no app code. List their ids in the `com.inth.INTEGRATIONS` meta-data, in `NativeConfig.automaticIntegrations`, or in the Expo plugin's new `integrations` option, such as `["firebaseAnalytics", "appsFlyer"]`. The plugin also writes the ids to the `com.inth.integrations` `Info.plist` array.

At launch the Android SDK looks each vendor SDK up in the app and drives it with the same helper as the manual integration, so the mapping and the start and stop order are unchanged. Inth supplies the Google DMA EEA flag for AppsFlyer, Adjust and Branch: `true` under an IAB TCF policy, in an EEA country, or when the country is unknown. A vendor SDK that is missing or unsupported, such as AppsFlyer 7 or Adjust v4, logs one warning and is skipped. Inth still adds no vendor dependency, and its consumer R8 rules keep the vendor members it calls. Singular also needs `com.inth.SINGULAR_SDK_KEY` and `com.inth.SINGULAR_SDK_SECRET`, because Inth initializes it.

The manual helpers are unchanged.
