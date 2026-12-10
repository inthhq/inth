---
title: Firebase Analytics
description: Connect Firebase Analytics Consent Mode v2 signals to native Inth
  permissions in Swift, Kotlin, React Native, and Expo.
seoTitle: Firebase Analytics consent for mobile with Inth
seoDescription: Connect Firebase Analytics to Inth in Swift, Android, React
  Native, and Expo with all four Consent Mode v2 signals driven by consent.
group: integrations
---

The bundled Firebase Analytics helper in `InthApple`, `inth-android`, and `@inth/react-native/integrations` maps Inth permissions to Firebase's four Consent Mode v2 signals and collection switch. `analytics` drives `analytics_storage` and collection; `marketing` drives `ad_storage`, `ad_user_data`, and `ad_personalization`, matching the [web Google Tag mapping](https://inth.com/docs/sdk/integrations/google-tag#how-categories-map-to-google-consent-types). Pending permission denies every signal and keeps collection disabled.

Your app installs Firebase separately. For web apps, use [Google Tag](https://inth.com/docs/sdk/integrations/google-tag).

## Before you start

Complete the [Swift](../frameworks/swift/quickstart.md), [Android](https://inth.com/docs/sdk/android/quickstart), or [React Native](https://inth.com/docs/sdk/react-native/quickstart) quickstart and add `analytics`, plus `marketing` if you run Google ads, to your Inth policy and native config. See mobile availability for [Swift](../frameworks/swift/availability.md), [Android](https://inth.com/docs/sdk/android/availability), or [React Native](https://inth.com/docs/sdk/react-native/availability).

Install Firebase using the [Apple](https://firebase.google.com/docs/ios/setup), [Android](https://firebase.google.com/docs/android/setup), or [React Native Firebase](https://rnfirebase.io/analytics/usage) setup guides first. This helper updates Firebase Consent Mode only, not IAB, Google Mobile Ads, or ATT; see mobile IAB and ads for [Swift](../frameworks/swift/iab.md), [Android](https://inth.com/docs/sdk/android/iab), or [React Native](https://inth.com/docs/sdk/react-native/iab).

## Control native startup first

Disable Firebase Analytics collection by default in your native build config.

In iOS `Info.plist`:

```xml title="Info.plist"
<key>FIREBASE_ANALYTICS_COLLECTION_ENABLED</key>
<false/>
```

In Android `AndroidManifest.xml`, inside `<application>`:

```xml title="AndroidManifest.xml"
<meta-data
	android:name="firebase_analytics_collection_enabled"
	android:value="false" />
```

Firebase persists runtime collection grants across launches, overriding these defaults. Reconcile Inth permission early in native startup; see [Firebase's collection guide](https://firebase.google.com/docs/analytics/configure-data-collection).

### Deny Consent Mode signals by default

Set all four Consent Mode defaults to denied so nothing is granted at launch before Inth runs.

In iOS `Info.plist`:

```xml title="Info.plist"
<key>GOOGLE_ANALYTICS_DEFAULT_ALLOW_ANALYTICS_STORAGE</key>
<false/>
<key>GOOGLE_ANALYTICS_DEFAULT_ALLOW_AD_STORAGE</key>
<false/>
<key>GOOGLE_ANALYTICS_DEFAULT_ALLOW_AD_USER_DATA</key>
<false/>
<key>GOOGLE_ANALYTICS_DEFAULT_ALLOW_AD_PERSONALIZATION_SIGNALS</key>
<false/>
```

In Android `AndroidManifest.xml`, inside `<application>`:

```xml title="AndroidManifest.xml"
<meta-data
	android:name="google_analytics_default_allow_analytics_storage"
	android:value="false" />
<meta-data
	android:name="google_analytics_default_allow_ad_storage"
	android:value="false" />
<meta-data
	android:name="google_analytics_default_allow_ad_user_data"
	android:value="false" />
<meta-data
	android:name="google_analytics_default_allow_ad_personalization_signals"
	android:value="false" />
```

In bare React Native, set all five keys to `false` in `firebase.json`. On Android, React Native Firebase defaults omitted keys to `true`:

```json title="firebase.json"
{
	"react-native": {
		"analytics_auto_collection_enabled": false,
		"analytics_default_allow_analytics_storage": false,
		"analytics_default_allow_ad_storage": false,
		"analytics_default_allow_ad_user_data": false,
		"analytics_default_allow_ad_personalization_signals": false
	}
}
```

In Expo, when Firebase Analytics is installed or configured, Inth's config plugin writes the four denied Consent Mode defaults with `tools:replace="android:value"` on prebuild. Keep the [native startup gate](https://inth.com/docs/sdk/react-native/native-behaviour) because JavaScript runs after native launch. Expo needs a custom native build, not Expo Go.

## Connect a Swift app

Add `FirebaseAnalyticsOwner.swift` to your app target:

```swift title="FirebaseAnalyticsOwner.swift"
import InthApple
import InthCore

final class FirebaseAnalyticsOwner {
    private let consent: FirebaseAnalyticsIntegration

    init(
        core: ConsentCore,
        setConsent: @escaping @Sendable (FirebaseAnalyticsConsent) -> Void,
        setCollectionEnabled: @escaping @Sendable (Bool) -> Void
    ) {
        consent = FirebaseAnalyticsIntegration(
            core: core,
            setConsent: setConsent,
            setCollectionEnabled: setCollectionEnabled
        )
    }

    func stop() { consent.cancel() }
    func syncAfterReset() { consent.sync() }
}
```

After installing Inth and Firebase, construct and retain `firebaseOwner` for the app lifetime:

```swift
import FirebaseAnalytics

let firebaseOwner = FirebaseAnalyticsOwner(
    core: core,
    setConsent: { consent in
        Analytics.setConsent([
            .analyticsStorage: consent.analyticsStorage ? .granted : .denied,
            .adStorage: consent.adStorage ? .granted : .denied,
            .adUserData: consent.adUserData ? .granted : .denied,
            .adPersonalization: consent.adPersonalization ? .granted : .denied,
        ])
    },
    setCollectionEnabled: { Analytics.setAnalyticsCollectionEnabled($0) }
)
```

Pass direct Firebase calls; async dispatch can reorder grants and withdrawals. The helper applies current permission before returning, and releasing it denies all signals and disables collection.

## Automatic setup on Android

Inth can connect Firebase Analytics with configuration alone. Declare `firebaseAnalytics` inside `<application>`:

```xml title="AndroidManifest.xml"
<meta-data
	android:name="com.inth.INTEGRATIONS"
	android:value="firebaseAnalytics" />
```

If you install Inth in code instead of from the manifest, pass the same choice to `NativeConfig`:

```kotlin
InthAndroid.install(
	this,
	NativeConfig(
		projectUrl = "https://your-project.inth.app",
		automaticIntegrations = setOf(AutomaticIntegration.FIREBASE_ANALYTICS),
	),
)
```

When Inth starts, it calls `FirebaseAnalytics.getInstance(context)` and runs the same helper as [Connect an Android app](#connect-an-android-app): the same four Consent Mode v2 types, the same order, and the same collection switch. It connects once `Application.onCreate` has returned, before your first activity starts, and keeps the helper for the life of the process. Keep the denied defaults from [Deny Consent Mode signals by default](#deny-consent-mode-signals-by-default) in your manifest; Inth does not write them on native Android.

Inth adds no Firebase dependency. If the Firebase SDK is not in the app, or its version is not supported, Inth logs one warning under the `inth` tag and starts without it. List several ids separated by commas, such as `firebaseAnalytics,appsFlyer`. The `inth-android` consumer R8 rules keep the Firebase members Inth calls, so minified builds work. Use the automatic setup or the manual helper below, not both.

## Automatic setup on iOS

Inth can drive Firebase Analytics for you with no helper code. It calls `setConsent` with all four Consent Mode v2 types and `setAnalyticsCollectionEnabled` with the same mapping and order as the helper above.

In a Swift app, add the id to your configuration before you install Inth:

```swift
var configuration = InthAppleConfiguration(projectURL: "https://your-project.inth.app")
configuration.automaticIntegrations = [.firebaseAnalytics]
let core = try InthApple.install(configuration)
```

In bare React Native on iOS, list the id in the `com.inth.integrations` array in `Info.plist`, then rebuild the native app. In Expo, use the plugin's `integrations` option instead (see [Automatic setup in Expo](#automatic-setup-in-expo)); it writes this key for you:

```xml title="Info.plist"
<key>com.inth.integrations</key>
<array>
	<string>firebaseAnalytics</string>
</array>
```

Inth looks for the Firebase Analytics SDK in your app at runtime and does not link it. If the SDK is missing, or is a version Inth does not drive, Inth logs one warning and connects nothing. Inth keeps the connection for the life of the app, so do not also create the helper yourself. Other ids are `firebaseAnalytics`, `appsFlyer`, `adjust`, `branch`, `singular`, and `posthog`; unknown ids are logged and ignored.

Keep the `Info.plist` defaults from [Control native startup first](#control-native-startup-first). Firebase reads them at launch, before Inth runs, and an app cannot write them at runtime. Inth connects Firebase once `FirebaseApp.configure()` has run. If Inth installs first, as the React Native bridge does before your app delegate, it waits for that call.

## Connect an Android app

Add this helper using your app's package name:

```kotlin title="FirebaseConsent.kt"
package com.inth.demo

import com.inth.android.integrations.FirebaseAnalyticsConsent
import com.inth.android.integrations.FirebaseAnalyticsIntegration
import com.inth.core.Inth

fun connectAppFirebaseAnalytics(
	setConsent: (FirebaseAnalyticsConsent) -> Unit,
	setCollectionEnabled: (Boolean) -> Unit,
	onError: (Exception) -> Unit,
): FirebaseAnalyticsIntegration {
	val core = checkNotNull(Inth.current) { "Install Inth before connecting analytics" }
	return FirebaseAnalyticsIntegration(
		core = core,
		setConsent = setConsent,
		setCollectionEnabled = setCollectionEnabled,
		onError = onError,
	)
}
```

Call it from `Application` startup and retain `firebaseConsent` on an application or service owner:

```kotlin
import com.google.firebase.analytics.FirebaseAnalytics
import com.google.firebase.analytics.FirebaseAnalytics.ConsentStatus
import com.google.firebase.analytics.FirebaseAnalytics.ConsentType

val firebase = FirebaseAnalytics.getInstance(this)
val firebaseConsent = connectAppFirebaseAnalytics(
	setConsent = { consent ->
		firebase.setConsent(mapOf(
			ConsentType.ANALYTICS_STORAGE to
				if (consent.analyticsStorage) ConsentStatus.GRANTED else ConsentStatus.DENIED,
			ConsentType.AD_STORAGE to
				if (consent.adStorage) ConsentStatus.GRANTED else ConsentStatus.DENIED,
			ConsentType.AD_USER_DATA to
				if (consent.adUserData) ConsentStatus.GRANTED else ConsentStatus.DENIED,
			ConsentType.AD_PERSONALIZATION to
				if (consent.adPersonalization) ConsentStatus.GRANTED else ConsentStatus.DENIED,
		))
	},
	setCollectionEnabled = firebase::setAnalyticsCollectionEnabled,
	onError = ::reportAnalyticsError,
)
```

Callbacks run synchronously and disable collection before updating consent. `onError` must work while analytics is disabled and must not throw; construction, `sync()`, and `close()` can throw. The native core keeps applying consent until `close()`.

## Connect React Native or Expo

Copy the connection function into `firebase-consent.ts`:

```ts title="firebase-consent.ts"
import { connectFirebaseAnalytics } from '@inth/react-native/integrations';
import type {
	ConsentIntegration,
	FirebaseAnalyticsClient,
} from '@inth/react-native/integrations';

export const connectAppFirebaseAnalytics = (
	analytics: FirebaseAnalyticsClient,
	onError: (error: unknown) => void
): ConsentIntegration => connectFirebaseAnalytics(analytics, { onError });
```

Wrap React Native Firebase's modular functions in `firebase-vendor.ts`:

```ts title="firebase-vendor.ts"
import {
	getAnalytics,
	setAnalyticsCollectionEnabled,
	setConsent,
} from '@react-native-firebase/analytics';

import { connectAppFirebaseAnalytics } from './firebase-consent';

export function connectFirebaseVendor(onError: (error: unknown) => void) {
	const analytics = getAnalytics();
	return connectAppFirebaseAnalytics(
		{
			setConsent: (settings) => setConsent(analytics, settings),
			setAnalyticsCollectionEnabled: (enabled) =>
				setAnalyticsCollectionEnabled(analytics, enabled),
		},
		onError
	);
}
```

Call `connectFirebaseVendor` once at startup, retain the handle across routes, and await `ready`:

```ts
const firebaseConsent = connectFirebaseVendor(reportAnalyticsError);
await firebaseConsent.ready;
```

Handle errors in `onError` and the `ready`, `sync()`, and `disconnect()` promises. The helper serializes async calls and rereads native permission before enabling collection.

## Automatic setup in Expo

Add `integrations` to Inth's config plugin:

```json title="app.json"
{
	"plugins": [
		[
			"@inth/react-native",
			{
				"projectUrl": "https://your-project.inth.app",
				"integrations": ["firebaseAnalytics"]
			}
		]
	]
}
```

Prebuild writes `com.inth.INTEGRATIONS` to the Android manifest and the `com.inth.integrations` array to `Info.plist`. It refuses an unknown id, and removes both keys when you remove the option. On Android, the native SDK connects the vendor at launch, before JavaScript runs, so you do not need the JavaScript connection function above. React Native Firebase initializes the native Firebase SDK before Inth connects. Keep `firebase.json` set as in [Deny Consent Mode signals by default](#deny-consent-mode-signals-by-default).

## Handle reset and teardown

After resetting Firebase settings, reapply permission without creating a consent record via `syncAfterReset()` on Swift, `sync()` on Android, or `await firebaseConsent.sync()` on React Native. For final teardown, call `stop()`, `close()`, or `await firebaseConsent.disconnect()`. Teardown disables collection but does not delete historical data.

## Check the integration

Test an opt-in policy with Firebase debug tools:

1. Launch pending and after Reject all; confirm all four signals stay denied and collection stays off.
2. Grant `analytics` only; confirm `analytics_storage` is granted, ad signals stay denied, and collection turns on.
3. Grant `marketing`; confirm all three ad signals become granted.
4. Withdraw both; confirm collection turns off and all four signals return to denied.
5. Relaunch after grant and refusal, verifying native startup before JavaScript.
6. Reset Firebase settings, call `sync()`, and verify permission reapplies without a new record.

Type-checked against React Native Firebase `27.1.0`. Complete mobile verification for [Swift](../frameworks/swift/verify.md), [Android](https://inth.com/docs/sdk/android/verify), or [React Native](https://inth.com/docs/sdk/react-native/verify) on real devices.
