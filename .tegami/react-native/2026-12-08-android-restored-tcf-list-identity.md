---
packages:
  "@inth/react-native": patch
---

### Android: a restored TCF decision keeps its vendor list identity

On the React Native path, the Android core restored the IAB decision after a restart without `listIdentity`, so the restored `iabConsent` no longer equaled the decision that was saved. The core already keeps the list identity of each saved TC String; the restore now reads it back, as the policy session's restore does.
