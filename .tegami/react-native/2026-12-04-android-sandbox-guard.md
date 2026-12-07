---
packages:
  "@inth/react-native": patch
---

### Android: a release build refuses an unclaimed sandbox project

A project made by `npx inth init` without an account is a temporary sandbox on a `sandbox-…-inth-sandbox.inth.app` URL, and it stops answering when it expires. The web SDK already fails a production build against one, and Swift refuses it at install. Now an Android app that is not debuggable does the same: `InthAndroid.install` throws `UnclaimedSandboxInReleaseBuildException` for that URL and starts no core, as it does for `dryRun`. Manifest startup logs the message under the `inth` tag and leaves Inth inactive. Run `npx inth login` to claim the project and use the URL it prints. For a preview build, set `NativeConfig.allowUnclaimedSandbox` or the `com.inth.ALLOW_UNCLAIMED_SANDBOX` meta-data.

Debuggable builds still install. The core reads `/init`'s `unclaimed` expiry into `snapshot.unclaimed` and logs it once. Nothing at runtime blocks consent.

The React Native module starts from the same manifest meta-data, so a React Native release build pointed at a sandbox URL stays inactive on Android too. A bare React Native app can set `com.inth.ALLOW_UNCLAIMED_SANDBOX` in `AndroidManifest.xml`; the Expo config plugin has no option for it yet.
