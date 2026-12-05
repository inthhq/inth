---
packages:
  "@inth/react-native": patch
---

### Swift: a release build refuses an unclaimed sandbox project

A project made by `npx inth init` without an account is a temporary sandbox on a `sandbox-…-inth-sandbox.inth.app` URL, and it stops answering when it expires. The web SDK already fails a production build against one. Now a Swift release build throws `unclaimedSandboxInReleaseBuild` from `InthApple.install` for that URL and starts no core, as it does for `dryRun`. Run `npx inth login` to claim the project and use the URL it prints. Set `allowUnclaimedSandbox` on the configuration for a TestFlight build.

Debug builds still install. The core reads `/init`'s `unclaimed` expiry, logs it once, and exposes it as `ConsentCore.unclaimed`. Nothing at runtime blocks consent.

The React Native bridge goes through the same install, so a React Native release build pointed at a sandbox URL fails to install too. It has no way to set `allowUnclaimedSandbox` yet.
