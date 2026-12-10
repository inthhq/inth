# @inth/nitro-ui

Native consent management SDK for [NitroUI](https://nitro-ui.com/) iOS and Android apps.

`@inth/nitro-ui` connects your NitroUI React tree to the native Swift (`InthCore`, `InthApple`, `InthConsentUI`) and Kotlin (`inth-core`, `inth-android`, `inth-consent-ui`) consent engines through a Nitro v1 `HybridObject` (`InthNitro`), with zero `react-native` dependency.

## Features

- **Native consent screens out of the box.** SwiftUI on iOS (`UIHostingController` over the active `UIWindowScene`) and Jetpack Compose on Android (`ConsentHost` over `NitroActivity`).
- **Pre-JS startup.** `InthNitroActivityInitializer` (`NitroActivityInitializer`) hydrates `InthAndroid` on Android before Hermes starts; iOS reads `Info.plist` on startup or attaches to an app-installed `InthApple` core.
- **NitroUI React components.** `ConsentBanner`, `ConsentDialog`, `ConsentPreferences`, `PrivacyChoicesLink`, and `OptOutConfirmation` built on `nitro-ui-renderer`.
- **Headless hooks and gates.** `InthProvider`, `ConsentGate`, `ConsentReady`, `ConsentPrompt`, `ConsentDraftProvider`, `useConsent`, `useConsentDecision`, `useConsentEvents`, `useOptOut`, `useOptIn`, `useOptOutState`, `useHas`, `useCodeVendors`, `useIABVendorAllowed`, `useAdTechProviderAllowed`, `useSetAge`, `useSnapshot`, `useSaveConsents`, IAB TCF / GPP hooks, and iOS App Tracking Transparency sequencing.
- **Policies session (`@inth/nitro-ui/session`).** Includes `createMmkvSessionStore` for synchronous persistence with `nitro-mmkv`.
- **Mobile vendor integrations (`@inth/nitro-ui/integrations`).** Google Consent Mode v2, Firebase Analytics, PostHog, Sentry Replay, Amplitude, Mixpanel, Adjust, AdMob, AppsFlyer, Branch, Braze, Meta App Events, and Singular.
- **Test harness (`@inth/nitro-ui/testing`).** `createTestConsentClient` with simulated native screens and foreground lifecycle helpers.

## Prerequisites

- NitroUI (`nitro-ui-renderer` >= 0.2.0, `nitro-core` v1 bare environment)
- React 19.2–19.3
- iOS 16.0 or newer (Xcode 26+ / Swift 6.2+), NitroUI's floor. The other Inth SDKs need iOS 16.4.
- Android API 26 or newer (`compileSdk` 36, JDK 17), NitroUI's floor. The other Inth SDKs need API 24.
- An Inth hosted project URL (for example `https://your-project.inth.app`)

## Installation

Install `@inth/nitro-ui` in your NitroUI app and run `nitro-ui prepare` so NitroUI discovers the module, runs Nitrogen codegen, links the SwiftPM package on iOS, and registers the Android `NitroActivityInitializer`:

```sh
bun add @inth/nitro-ui
bun run nitro-ui prepare
```

### iOS setup

1. Add your Inth project URL to `ios/NitroUI/Info.plist`:

```xml
<key>com.inth.backend.url</key>
<string>https://your-project.inth.app</string>
```

For development and CI builds, you can also set `<key>com.inth.dryRun</key><true/>` (refused in release builds). Preview builds against an unclaimed sandbox can set `<key>com.inth.allowUnclaimedSandbox</key><true/>`, and zero-code vendor integrations can be listed under `<key>com.inth.integrations</key>`.

2. Keep `nitroUIRegisterAppModules()` in `ios/NitroUI/AppDelegate.swift` before `super.application`:

```swift
nitroUIRegisterAppModules()
```

To install and configure the Swift core manually instead of reading `Info.plist`, set `com.inth.nitroui.AutoBootstrap` to `false` in `Info.plist` and call `InthApple.install(...)` before `super.application`.

### Android setup

1. Ensure `mavenCentral()` is enabled in `android/settings.gradle.kts` inside `dependencyResolutionManagement.repositories`. The `com.inth:*` artifacts (`inth-core`, `inth-android`, `inth-consent-ui`) resolve from Maven Central with no extra repository or credentials:

```kotlin
dependencyResolutionManagement {
  repositories {
    google()
    mavenCentral()
  }
}
```

2. Add your Inth project URL to `android/app/src/main/AndroidManifest.xml` inside `<application>` (Android keys are uppercase; legacy `com.inth.BACKEND_URL` is also accepted):

```xml
<meta-data
  android:name="com.inth.PROJECT_URL"
  android:value="https://your-project.inth.app" />
```

For development and CI builds, you can also set `com.inth.DRY_RUN` to `true` (refused in release builds).

3. `nitro-ui prepare` automatically registers `com.inth.nitroui.InthNitroActivityInitializer` in `NitroActivity` and applies `android/build.gradle`, which:
   - Links `com.inth:inth-core`, `com.inth:inth-android`, and `com.inth:inth-consent-ui` (set `inth.nativeUI=false` in `android/gradle.properties` to omit `inth-consent-ui` and switch to the stub source set).
   - Merges `android/src/main/AndroidManifest.xml` to remove `com.inth.android.InthInitializer` so `InthNitroActivityInitializer` owns startup with `platform = "nitro-ui"` and honors `com.inth.nitroui.AUTO_BOOTSTRAP`.

To install the Kotlin core yourself, set `<meta-data android:name="com.inth.nitroui.AUTO_BOOTSTRAP" android:value="false" />` and call `InthAndroid.install(this, NativeConfig(projectUrl = ..., platform = InthProtocol.PLATFORM_NITRO_UI))` in your `Application.onCreate`.

## Usage

### Stock native screens (recommended)

```tsx
import { InthProvider, useConsent } from '@inth/nitro-ui';
import { Text, View } from 'nitro-ui-renderer';

function AnalyticsGate() {
	const allowed = useConsent('analytics');
	return <Text>{allowed ? 'Analytics enabled' : 'Analytics off'}</Text>;
}

export function App() {
	return (
		<InthProvider privacyPolicyUrl="https://example.com/privacy">
			<View layout={{ flex: 1, justifyContent: 'center', paddingHorizontal: 24 }}>
				<AnalyticsGate />
			</View>
		</InthProvider>
	);
}
```

When `<InthProvider>` already received `privacyPolicyUrl`, calls to `presentPreferences()` and `presentConsentPrompt()` can omit the URL argument.

Pass `theme` to `<InthProvider theme={consentTheme}>` to update the native SwiftUI and Jetpack Compose screens live at runtime without rebuilding the binary. `createConsentTheme` and `<InthProvider theme={...}>` accept the same unified `ConsentThemeOptions` token schema as `@inth/react-native` and web, so one theme object styles both native screens and NitroUI JS components.

### NitroUI JS components

> **Accessibility limitation (`nitro-ui-renderer` 0.3.0):** `nitro-ui-renderer`'s `View` does not yet expose accessibility labels, roles, or states on individual controls. The NitroUI JS components announce their surface title through VoiceOver and TalkBack when they open, but cannot expose per-button or per-switch accessibility semantics. Use the stock native SwiftUI and Jetpack Compose screens via the default `autoPresent` for full screen-reader accessibility.

```tsx
import { ConsentBanner, InthProvider } from '@inth/nitro-ui';
import { View } from 'nitro-ui-renderer';

export function App() {
	return (
		<InthProvider
			autoPresent={false}
			privacyPolicyUrl="https://example.com/privacy"
		>
			<View layout={{ flex: 1 }}>
				{/* Your screens. */}
				<ConsentBanner brand={{ name: 'Acme' }} />
			</View>
		</InthProvider>
	);
}
```

`ConsentBanner` is a full page by default, as the stock native screens are: your app's name over a large title, centred, and a footer with Customize, then Reject all beside Accept all. Customize unfolds the settings in place. Pass `presentation="card"` for a card at the bottom of the screen over your app. The policy's blocking rule decides the rest: a first layer that does not block gets a × that closes it without recording a choice, and a blocking card dims your app. Open standing settings from your app's own settings screen with `ConsentDialog`. When the stock native screens draw the prompt instead, `<InthProvider presentation="card">` chooses the card for them.

Under an IAB TCF policy these components draw nothing themselves. `ConsentBanner` opens the native IAB banner, which lists the vendors and Google's ad tech providers before a save, and `ConsentDialog` opens the native IAB settings. Both need the provider's `privacyPolicyUrl` and a build with the stock screens. To draw your own TCF screen, use the headless IAB hooks (`useIAB`).

### Policies session with `nitro-mmkv`

```ts
import { MMKV } from 'nitro-mmkv';
import {
	createMmkvSessionStore,
	createNativeConsentSession,
} from '@inth/nitro-ui/session';

const storage = createMmkvSessionStore(new MMKV({ id: 'inth-consent' }));
export const consentSession = createNativeConsentSession({
	projectUrl: 'https://your-project.inth.app',
	storage,
});
```

## Subpath exports

- `@inth/nitro-ui`: provider, core hooks, NitroUI components, theme helpers, presenter helpers, and error classes.
- `@inth/nitro-ui/session`: `createNativeConsentSession`, storage adapters (`createMmkvSessionStore`, `createHydratedSessionStore`, `createMemorySessionStore`), and session hooks (`useConsentSession`, `useEnvelope`, `useSessionText`, `useControl`, `useContinue`).
- `@inth/nitro-ui/integrations`: mobile vendor SDK connectors and Google Consent Mode v2 helpers.
- `@inth/nitro-ui/testing`: `createTestConsentClient` and test doubles.
- `@inth/nitro-ui/protocol`: wire protocol types, constants, and snapshot shape helpers.
- `@inth/nitro-ui/advanced`: low-level bridge, client, selector, presenter parser, and tracking journey helpers.

## License

[Apache License 2.0](../../LICENSE)
