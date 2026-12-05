# @inth/nitro-ui: notes for coding agents

`@inth/nitro-ui` brings Inth native consent management to NitroUI iOS and Android apps without React Native.

## Architecture rules

- **Native owns consent state**: Swift (`InthCore`, `InthApple`, `InthConsentUI`) on iOS and Kotlin (`inth-core`, `inth-android`, `inth-consent-ui`) on Android own policy evaluation, durable storage, and offline delivery queues. JavaScript renders snapshots and forwards user intents through the `InthNitro` Nitro v1 `HybridObject`.
- **Zero `react-native` dependency**: Never import `react-native` or Expo modules in this package. Use `nitro-ui-renderer` for views/gestures/safe-area/color-scheme and `getNativeAppLifecycle()` (backed by `HybridInthNitro.isAppActive()` and `addAppActiveListener()`) for foreground lifecycle events.
- **Lazy Nitro runtime lookup**: `src/native/get-native-inth.ts` looks up `inth.nitroui.InthNitro` lazily from `globalThis.NitroModulesProxy` rather than statically importing `#nitro/InthNitro` or `nitro-core`, so `@inth/nitro-ui/testing` imports cleanly in Node, Vitest, and Jest without generated Nitro files.
- **Native autolinking**:
  - `nitro.json` declares `environment: "bare"`, `apple.moduleName: "InthNitroUI"`, `android.cxxLibName: "InthNitroUI"`, and `cxxNamespace: ["inth", "nitroui"]`.
  - `package.json` maps `#nitro/*` to `./nitrogen/generated/shared/javascript/*.cjs` and registers `com.inth.nitroui.InthNitroActivityInitializer` under `nitroUI.android.activityInitializer`.
  - `Package.swift` uses `platforms: [.iOS(.v16), .macOS(.v13)]` to match NitroUI's `NitroUIApp` manifest floor, keeps Nitro targets split into typed bindings for Swift 6.2.4, and builds standalone (`InthNitroUIBridge` + tests) outside a NitroUI app or full `InthNitroUI` (`NitroModules`) inside one.
  - `android/build.gradle` selects `src/nativeUi/java` vs `src/withoutNativeUi/java` based on `inth.nativeUI`, and merges `android/src/main/AndroidManifest.xml` (removing `com.inth.android.InthInitializer`) so `InthNitroActivityInitializer` owns startup.
  - Keep `vendor/InthCore`, `vendor/InthApple`, and `vendor/InthConsentUI` synced with `packages/swift/Sources/` via `bun packages/nitro-ui/scripts/sync-vendored-swift.ts`.
- **Accessibility**: `nitro-ui-renderer`'s `View` has no accessibility properties (0.3.0), so the JavaScript stock components cannot give a control a label, role or state. They speak a surface's title through `announceForAccessibility` / `announceScreenChange` on `InthNitro` (`useAnnounceOnOpen`). The stock native screens (`autoPresent`, the default) are the accessible path.
- **Swift C++ interop safety**: Never name a parameter `result` in `src/specs/InthNitro.nitro.ts`; Swift 6.4's C++ bridging header emits a local variable named `result` inside throwing/returning thunks.
- **Android main Looper safety**: NitroUI runs Hermes on Android's main Looper, so any blocking network call (`Inth.flushPending()` in `refresh()`) must execute on a background worker thread.
- **Coded rejections**: Nitro v1 carries native rejections across C++ as strings (`"[INTH_*] message"` on iOS, `"java.lang.IllegalStateException: [INTH_*] message\n\tat ..."` via `fbjni` on Android). `normalizeNitroError()` in `src/native/get-native-inth.ts` strips the optional Java class prefix and stack trace and restores `error.code`.
- **Hosted projects only**: Set `com.inth.backend.url` in `ios/NitroUI/Info.plist` and `com.inth.BACKEND_URL` in `android/app/src/main/AndroidManifest.xml` to the project URL from the Inth dashboard (`https://<project>.inth.app`). Use `com.inth.dryRun` (iOS) / `com.inth.DRY_RUN` (Android) only in debug/CI builds; release builds refuse to start with it.
