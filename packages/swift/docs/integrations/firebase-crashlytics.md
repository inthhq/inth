---
title: Firebase Crashlytics
description: Gate Firebase Crashlytics collection on Inth consent in Swift,
  Kotlin, React Native, and Expo.
seoTitle: Firebase Crashlytics consent for mobile apps with Inth
seoDescription: Disable Crashlytics auto-collection at launch and sync
  setCrashlyticsCollectionEnabled with Inth consent in Swift, Android, React
  Native, and Expo.
group: integrations
lastModified: "2026-12-09T20:30:05Z"
lastAuthor: Kaylee
---

The bundled Firebase Crashlytics helper in `InthApple`, `inth-android`, `@inth/react-native/integrations`, and `@inth/nitro-ui/integrations` toggles Crashlytics collection from an optional Inth category (`analytics` by default). Your app installs Firebase Crashlytics separately. There is no web helper.

[Firebase Analytics](./firebase-analytics.md) and the `firebaseAnalytics` automatic integration do **not** gate Crashlytics. Crashlytics uses its own build-time default and runtime switch.

## When to gate Crashlytics

Teams treat crash reporting differently depending on what they attach to crash payloads and which jurisdictions apply:

* **`necessary` (do not gate).** If Crashlytics collects strictly operational crash stack traces without user identifiers, custom behavioral keys, or cross-app profiling, many teams classify it as strictly necessary and leave auto-collection enabled without this helper.
* **`analytics` (gate with this helper).** If your legal review classifies Crashlytics telemetry, installation UUIDs, or user-linked diagnostics as optional analytics, disable auto-collection at startup and bind this helper.

## Control native startup first

Disable Crashlytics auto-collection in your native build config so no crash reports upload before Inth runs.

In iOS `Info.plist`:

```xml title="Info.plist"
<key>FirebaseCrashlyticsCollectionEnabled</key>
<false/>
```

In Android `AndroidManifest.xml`, inside `<application>`:

```xml title="AndroidManifest.xml"
<meta-data
	android:name="firebase_crashlytics_collection_enabled"
	android:value="false" />
```

In React Native (`@react-native-firebase/crashlytics`), disable auto-collection in `firebase.json`:

```json title="firebase.json"
{
	"react-native": {
		"crashlytics_auto_collection_enabled": false
	}
}
```

Crashlytics persists runtime calls to `setCrashlyticsCollectionEnabled` across launches, overriding these defaults. Reconcile Inth consent on every launch.

## Connect a Swift app

Complete the [Swift quickstart](../frameworks/swift/quickstart.md), add `analytics` to your policy, and retain `CrashlyticsConsentOwner` after `FirebaseApp.configure()`:

```swift title="CrashlyticsConsentOwner.swift"
import FirebaseCrashlytics
import InthApple
import InthCore

final class CrashlyticsConsentOwner {
    private let integration: FirebaseCrashlyticsIntegration

    init(core: ConsentCore) {
        integration = FirebaseCrashlyticsIntegration(
            core: core,
            setCrashlyticsCollectionEnabled: { enabled in
                Crashlytics.crashlytics().setCrashlyticsCollectionEnabled(enabled)
            }
        )
    }

    func stop() { integration.cancel() }
    func sync() { integration.sync() }
}
```

## Connect an Android app

Complete the [Android quickstart](https://inth.com/docs/sdk/android/quickstart), add `analytics` to your policy, and retain the helper on your `Application` or service owner:

```kotlin title="CrashlyticsConsent.kt"
import com.google.firebase.crashlytics.FirebaseCrashlytics
import com.inth.android.integrations.FirebaseCrashlyticsIntegration
import com.inth.core.Inth

fun connectCrashlyticsConsent(onError: (Exception) -> Unit): FirebaseCrashlyticsIntegration {
	val core = checkNotNull(Inth.current) { "Install Inth before connecting Crashlytics" }
	val crashlytics = FirebaseCrashlytics.getInstance()
	return FirebaseCrashlyticsIntegration(
		core = core,
		setCrashlyticsCollectionEnabled = { crashlytics.isCrashlyticsCollectionEnabled = it },
		onError = onError,
	)
}
```

## Connect React Native or Expo

Complete the [React Native quickstart](https://inth.com/docs/sdk/react-native/quickstart) and wrap `@react-native-firebase/crashlytics`:

```ts title="crashlytics-consent.ts"
import { connectFirebaseCrashlytics } from '@inth/react-native/integrations';
import {
	getCrashlytics,
	setCrashlyticsCollectionEnabled,
} from '@react-native-firebase/crashlytics';

export const connectAppCrashlytics = (onError: (error: unknown) => void) => {
	const crashlytics = getCrashlytics();
	return connectFirebaseCrashlytics(
		{
			setCrashlyticsCollectionEnabled: (enabled) =>
				setCrashlyticsCollectionEnabled(crashlytics, enabled),
		},
		{ onError }
	);
};
```

Call `connectAppCrashlytics` once at startup, retain the handle, and await `ready`:

```ts
const crashlyticsConsent = connectAppCrashlytics(reportError);
await crashlyticsConsent.ready;
```

Expo requires a custom native build, not Expo Go.

## Handle reset and teardown

Call `sync()` on Swift or Android, or `await crashlyticsConsent.sync()` on React Native, to reapply current consent without writing a new consent record. Calling `stop()`, `close()`, or `disconnect()` disables Crashlytics collection and unsubscribes. Already-cached unsent crash reports are not deleted by disabling collection; call `deleteUnsentReports` if your policy requires clearing them on withdrawal.

## Check the integration

1. Launch with no saved choice and after Reject all. Confirm `isCrashlyticsCollectionEnabled` stays `false`.
2. Grant `analytics`. Confirm collection enables and a test crash uploads on the next launch.
3. Withdraw `analytics`. Confirm collection disables immediately.
4. Relaunch after both grant and refusal to confirm persisted Crashlytics state matches Inth.

Complete mobile verification for [Swift](../frameworks/swift/verify.md), [Android](https://inth.com/docs/sdk/android/verify), or [React Native](https://inth.com/docs/sdk/react-native/verify) on real devices.
