## @inth/react-native@0.1.5

### Clarify the AppsFlyer SDK 7 warning on iOS

The warning now recommends AppsFlyer iOS SDK 6.16 to 6.x and explains that the manual helper does not wait for SDK 7's session-ready listener.

## @inth/react-native@0.1.4

### Correct the AppsFlyer SDK 7 warning on Android

The warning now recommends AppsFlyer SDK 6.16 to 6.x and explains that the manual helper does not coordinate session startup for SDK 7.

## @inth/react-native@0.1.3

### Identify the SDK on consent init

Inspect the `x-inth-sdk` request header on `GET /v1/consent/init` to see the package, version and mode. The Swift and Kotlin SDKs report `inth-swift` and `inth-kotlin`. React Native and Nitro UI report their own package names. In a browser, React Native sends `sdk` and `mode` as query parameters on cross-origin requests.

### Edit individual IAB choices on Android

Android users can now change purposes, vendors and special features in the native IAB settings screen before saving. Previously the switches were disabled even when the screen supported saving individual choices.

### Keep Reject all available in iOS privacy settings

People who reopen the native IAB TCF privacy settings can withdraw consent in one tap. Reject all and Accept all stay available after a previous choice, including after the app restarts.

## @inth/react-native@0.1.2

### Open optional categories after a notice banner with settings-layer objections

Updated the Swift and Kotlin policy gates so a delivered first-layer notice with a notice-or-higher floor and settings-layer objection switches delivers those objection routes, matching the web engine. The pre-JS gate on iOS and Android now reads the policy's first-layer floor and objection placement, so it opens the same gates before JavaScript starts.

### Report a failed Android consent write

Android checks that the store acknowledged the consent queue before reporting a successful save. A failed grant stays out of the queue. A failed withdrawal continues to restrict processing in memory. Custom stores must implement writeDurably to confirm saves.

### Keep Android dry-run choices separate

Debug builds fetch the hosted policy and store test choices separately. A dry run cannot send consent commands, clear a real queued refusal, or replace it with a test grant.

### Respect marketing opt-outs before requesting tracking permission

On iOS the tracking prompt now reads restrictions from the active marketing gate. A signal without a matching policy binding leaves the prompt sequence unchanged.

### Keep explicit IAB objections when an iOS app restarts

On iOS, reopening privacy settings after a restart now preserves which purposes and vendors the person explicitly objected to in a saved IAB decision. This also applies to React Native and NitroUI apps using the Swift core. Existing TC strings continue to enforce the same permissions.

### Name settings links consistently

A settings link with no opt-out right uses the localized privacy settings label. The California opt-out title and icon are unchanged.

### Verify that Reject all stays in effect on iOS

A new regression test checks that reopening privacy settings and saving without edits keeps legitimate interests off for the tested IAB purposes and vendors. This adds test coverage only. App behavior is unchanged.

## @inth/react-native@0.1.1

### Customize sits below Reject all and Accept all

The first layer now puts Reject all beside Accept all, with Customize on its own row below them. This matches the web banner on a phone. A notice still shows Customize as a text link beside OK.

## @inth/react-native@0.1.0

### Initial public release (`0.1.0`)

Initial public release of the Inth mobile SDKs across iOS (SwiftPM), Android (Maven Central `com.inth:inth-core`, `com.inth:inth-android`, `com.inth:inth-consent-ui`), React Native (`@inth/react-native`), and NitroUI (`@inth/nitro-ui`):

- Native Swift and Kotlin consent engines with hosted policy resolution, offline queueing, identity sync, IAB TCF 2.4 / Google Additional Consent, and GPP support.
- Stock SwiftUI, Jetpack Compose, React Native, and NitroUI consent prompts, preference centers, and `PrivacyChoicesLink` with runtime theming and localization.
- Built-in integrations for Firebase Analytics & Crashlytics, PostHog, Mixpanel, Amplitude, Sentry Replay, Datadog, Segment, RudderStack, AppsFlyer, Adjust, Branch, Singular, Braze, RevenueCat, OneSignal, AdMob, AppLovin MAX, Meta App Events, and TikTok App Events.
- WebView consent bridge for syncing choices between native screens and embedded web views.
