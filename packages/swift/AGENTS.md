# inth-swift

> Native consent management for SwiftUI and UIKit apps: InthCore, InthApple, and optional InthConsentUI screens, native SDK gates, and IAB TCF/GPP authority.

These docs ship inside the package so coding agents can read them offline. Open the topic file you need from the list below — paths are relative to this file.

## Using these docs

These docs ship with the `inth` Swift package (`InthCore`, `InthApple`, and `InthConsentUI`). Start with the SwiftUI or UIKit quickstart, read `./SKILL.md` for integration rules, and see `README.md` beside this file for SwiftPM products. Online docs live at `https://inth.com/docs/sdk/swift`.

## Rules the integration keeps

- Install one engine, once, at launch, with `InthApple.install(InthAppleConfiguration(projectURL: ...))`, and keep the returned core. `Inth.current` returns it later. Never install a second engine.
- `projectURL` is the project URL from the Inth dashboard, such as `https://your-project.inth.app`. Mobile works only with Inth: no self-hosted backend, no offline mode, no custom transport, no `initURL`.
- `dryRun: true` drops consent records and is for development and CI. A release build refuses it, so pass it only inside `#if DEBUG`.
- `snapshot()`, `isAllowed(_:)`, `decision(for:)` and `isReady()` read cached state and never block, so SDK start-up code may call them on the main thread.
- Start an optional SDK only on `.granted`, and keep a `gate` subscription so a withdrawal stops it. `.pending` is not a refusal: keep listening. Disable the vendor's own automatic start first.
- Keep a Privacy settings action reachable after the first prompt closes.
- A successful save means the choice is stored on the device and queued for delivery. It does not mean the backend has it. Under `dryRun` nothing is queued.
- App Tracking Transparency and consent are separate. Neither grants the other.

## Start here

- [SwiftUI quickstart](./docs/frameworks/swift/quickstart.md)
- [UIKit setup](./docs/frameworks/swift/uikit.md)

## More documentation

[Documentation index](https://inth.com/docs/llms.txt) · [Full Markdown context](https://inth.com/docs/llms-full.txt). Prefer the index and individual pages for focused tasks.

## Frameworks

- [Availability](./docs/frameworks/swift/availability.md): Add the SwiftPM package for iOS, see which mobile SDK fits your app, and check what the 0.1.0 release supports.
- [Customize](./docs/frameworks/swift/customize.md): Style Inth's native SwiftUI and UIKit consent screens with ConsentTheme colors, typography, spacing, slots, layout, and copy.
- [IAB GPP](./docs/frameworks/swift/gpp.md): Enable IAB Global Privacy Platform strings in Swift apps and inspect the IABGPP_* keys the native engine writes.
- [Build your own UI](./docs/frameworks/swift/headless.md): Build custom SwiftUI consent prompts, preferences, and IAB screens with headless blocks and native SDK gates.
- [IAB and ads](./docs/frameworks/swift/iab.md): Configure native IAB TCF and Google Additional Consent v2, gate ad SDKs, and coordinate iOS ATT prompts in Swift apps.
- [Identity and reset](./docs/frameworks/swift/identity.md): Link app accounts with identify(), withdraw consent, and reset local choices in Swift apps.
- [Offline consent](./docs/frameworks/swift/offline.md): Persist consent choices offline in Swift apps, see what a fresh install does before its first network connection, and deliver queued records on reconnect.
- [Quickstart](./docs/frameworks/swift/quickstart.md): Add native Inth consent screens to a SwiftUI iOS app, keep privacy settings reachable, and gate optional SDKs.
- [Troubleshooting](./docs/frameworks/swift/troubleshooting.md): Fix missing native consent screens, protected storage errors, failed saves, and IAB setup issues in Swift apps.
- [UIKit](./docs/frameworks/swift/uikit.md): Host native Inth consent screens in a UIKit app with one root view controller and keep privacy settings reachable.
- [Verify consent](./docs/frameworks/swift/verify.md): Verify native startup gates, consent flows, offline persistence, withdrawal, IAB signals, and accessibility on real Swift builds.
- [Consent in WebViews](./docs/frameworks/swift/webview.md): Sync consent from a Swift app into a WebView so your website follows app consent without showing a second banner.

## Integrations

- [Adjust](./docs/integrations/adjust.md): Gate the Adjust mobile SDK on Inth consent and send Google DMA third-party sharing in Swift, Kotlin, React Native, and Expo.
- [AdMob](./docs/integrations/admob.md): Connect AdMob limited ads, personalization, and RDP to Inth marketing consent in Swift, Kotlin, React Native, and Expo.
- [Amplitude](./docs/integrations/amplitude.md): Gate Amplitude Browser SDK 2 on web consent or sync mobile Analytics opt-out with Inth in Swift, Kotlin, React Native, and Expo.
- [AppLovin MAX](./docs/integrations/applovin-max.md): Sync AppLovin MAX hasUserConsent and doNotSell flags with Inth marketing consent, opt-out, and GPP state in Swift, Kotlin, React Native, and Expo.
- [AppsFlyer](./docs/integrations/appsflyer.md): Start and stop AppsFlyer on Inth consent and send Google DMA consent data in Swift, Kotlin, React Native, and Expo.
- [Branch](./docs/integrations/branch.md): Set Branch attribution levels and Google DMA parameters from Inth consent in Swift, Kotlin, React Native, and Expo while keeping deep links working.
- [Braze](./docs/integrations/braze.md): Gate the Braze SDK on Inth consent and sync Google DMA consent attributes in Swift, Kotlin, React Native, and Expo.
- [Datadog RUM](./docs/integrations/datadog.md): Sync Datadog RUM TrackingConsent with Inth three-state consent decisions in Swift, Kotlin, React Native, and Expo.
- [Firebase Analytics](./docs/integrations/firebase-analytics.md): Connect Firebase Analytics Consent Mode v2 signals to native Inth permissions in Swift, Kotlin, React Native, and Expo.
- [Firebase Crashlytics](./docs/integrations/firebase-crashlytics.md): Gate Firebase Crashlytics collection on Inth consent in Swift, Kotlin, React Native, and Expo.
- [Meta App Events](./docs/integrations/meta-app-events.md): Sync Meta SDK automatic App Events, advertiser ID collection, and Limited Data Use with Inth consent in Swift, Kotlin, React Native, and Expo.
- [Mixpanel](./docs/integrations/mixpanel-analytics.md): Connect Mixpanel tracking to Inth consent on the web, Swift, Android, React Native, and Expo.
- [OneSignal](./docs/integrations/onesignal.md): Gate OneSignal data collection and push registration on Inth consent in Swift, Kotlin, React Native, and Expo.
- [Integrations](./docs/integrations/overview.md): Connect Inth to web and mobile analytics, tag managers, ad pixels, chat widgets and embeds.
- [PostHog](./docs/integrations/posthog.md): Gate PostHog analytics with Inth on web, Swift, Kotlin, React Native and Expo.
- [RevenueCat](./docs/integrations/revenuecat.md): Gate RevenueCat device identifier collection and ad attribution attributes on Inth consent in Swift, Kotlin, React Native, and Expo.
- [RudderStack](./docs/integrations/rudderstack.md): Gate RudderStack on web consent or sync mobile opt-out and destination consent maps with Inth in Swift, Kotlin, React Native, and Expo.
- [Segment](./docs/integrations/segment.md): Gate Segment Analytics.js on web consent or sync mobile categoryPreferences and opt-out with Inth in Swift, Kotlin, React Native, and Expo.
- [Sentry](./docs/integrations/sentry.md): Gate Sentry error monitoring, user data, and Session Replay on consent in web and mobile apps with Inth.
- [Singular](./docs/integrations/singular.md): Start Singular only after Inth consent allows it, then stop, resume, and limit data sharing in Swift, Android, React Native, and Expo.
- [TikTok App Events](./docs/integrations/tiktok-app-events.md): Gate TikTok Business SDK tracking, Limited Data Use, and advertiser tracking on Inth consent in Swift, Kotlin, React Native, and Expo.
