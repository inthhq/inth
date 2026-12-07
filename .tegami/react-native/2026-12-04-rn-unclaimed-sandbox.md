---
packages:
  "@inth/react-native": patch
---

### React Native: `allowUnclaimedSandbox` for preview builds, and `snapshot.unclaimed`

A release build against an unclaimed temporary sandbox project refuses to start Inth on iOS and Android. The Expo plugin's `allowUnclaimedSandbox: true` writes `com.inth.allowUnclaimedSandbox` to `Info.plist` and `com.inth.ALLOW_UNCLAIMED_SANDBOX` to the manifest so a preview build can start, and removes them when the option goes. The snapshot carries `unclaimed: { expiresAt }` while the project is unclaimed.
