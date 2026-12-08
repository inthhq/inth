---
packages:
  "@inth/react-native": patch
---

### iOS: connect Firebase Analytics and attribution SDKs with configuration only

Set `automaticIntegrations` on `InthAppleConfiguration` to `firebaseAnalytics`, `appsFlyer`, `adjust`, `branch` or `singular`, or list the same ids in the `com.inth.integrations` array in `Info.plist` for React Native and Expo. At install, Inth looks for each vendor's SDK in the app at runtime and drives the existing helper for it, with the same mapping, order and start and stop rules. Inth still does not link any vendor SDK: a missing SDK, or a version Inth does not drive, logs one warning and connects nothing. Unknown ids in `Info.plist` are logged and ignored. The default is empty, so nothing changes for existing apps, and the closure-based helpers are unchanged.

- Firebase Analytics connects once `FirebaseApp.configure()` has run. Keep the `GOOGLE_ANALYTICS_DEFAULT_ALLOW_*` and `FIREBASE_ANALYTICS_COLLECTION_ENABLED` `Info.plist` defaults, which apply before Inth runs.
- AppsFlyer needs iOS SDK 6.16 or later 6.x, Adjust iOS SDK v5, and Branch with `setConsumerProtectionAttributionLevel:`.
- Singular starts once the app has finished launching, with the SDK key and secret from `com.inth.singular.apiKey` and `com.inth.singular.secret` in `Info.plist`.
- Inth supplies the EEA flag for AppsFlyer, Adjust and Branch: `true` when the IAB TCF policy applies, when the resolved country is in the EEA, or when the country is unknown. `GoogleDMARegion.isEEA(core:)` exposes the rule for apps that use the helpers directly.
