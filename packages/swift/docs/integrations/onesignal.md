---
title: OneSignal
description: Gate OneSignal data collection and push registration on Inth
  consent in Swift, Kotlin, React Native, and Expo.
seoTitle: OneSignal consent for mobile apps with Inth
seoDescription: Sync OneSignal setConsentRequired and setConsentGiven with Inth
  consent permissions in Swift, Android, React Native, and Expo.
group: integrations
lastModified: "2026-12-09T20:30:05Z"
lastAuthor: Kaylee
---

The bundled OneSignal helper in `InthApple`, `inth-android`, `@inth/react-native/integrations`, and `@inth/nitro-ui/integrations` drives OneSignal's privacy consent flag from an optional Inth category (`marketing` by default). While consent is pending or denied, OneSignal holds all network requests and device registration. Your app installs OneSignal separately. There is no web helper.

## What the helper changes

| Consent                               | OneSignal call           |
| ------------------------------------- | ------------------------ |
| Category pending or denied at startup | `setConsentGiven(false)` |
| Category granted                      | `setConsentGiven(true)`  |
| Category withdrawn or closed          | `setConsentGiven(false)` |

## Before you start

Complete the [Swift](../frameworks/swift/quickstart.md), [Android](https://inth.com/docs/sdk/android/quickstart), or [React Native](https://inth.com/docs/sdk/react-native/quickstart) quickstart and add `marketing` (or `functionality` if OneSignal sends strictly transactional notifications) to your Inth policy and native config.

Require consent in OneSignal **before** calling `initialize`. Until `setConsentGiven(true)` runs, OneSignal suppresses network traffic, push token registration, and user tracking. OS notification permission (`requestPermission`) stays separate from consent.

## Connect a Swift app

Call `OneSignal.setConsentRequired(true)` before `OneSignal.initialize`, then retain `OneSignalConsentOwner`:

```swift title="OneSignalConsentOwner.swift"
import InthApple
import InthCore
import OneSignalFramework

final class OneSignalConsentOwner {
    private let integration: OneSignalIntegration

    init(core: ConsentCore, appId: String, launchOptions: [UIApplication.LaunchOptionsKey: Any]?) {
        OneSignal.setConsentRequired(true)
        OneSignal.initialize(appId, withLaunchOptions: launchOptions)
        integration = OneSignalIntegration(
            core: core,
            setConsentGiven: { OneSignal.setConsentGiven($0) }
        )
    }

    func stop() { integration.cancel() }
    func sync() { integration.sync() }
}
```

Pass `category: .functionality` if OneSignal handles only functional or transactional notifications.

## Connect an Android app

Set `OneSignal.consentRequired = true` before `OneSignal.initWithContext` in `Application.onCreate`:

```kotlin title="OneSignalConsent.kt"
import android.content.Context
import com.inth.android.integrations.OneSignalIntegration
import com.inth.core.Inth
import com.onesignal.OneSignal

fun connectOneSignalConsent(
	context: Context,
	appId: String,
	onError: (Exception) -> Unit,
): OneSignalIntegration {
	val core = checkNotNull(Inth.current) { "Install Inth before connecting OneSignal" }
	OneSignal.consentRequired = true
	OneSignal.initWithContext(context, appId)
	return OneSignalIntegration(
		core = core,
		setConsentGiven = { OneSignal.consentGiven = it },
		onError = onError,
	)
}
```

Pass `category = ConsentCategory.FUNCTIONALITY` if OneSignal sends only functional notifications.

## Connect React Native or Expo

```ts title="onesignal-consent.ts"
import { connectOneSignal } from '@inth/react-native/integrations';
import { OneSignal } from 'react-native-onesignal';

export const connectAppOneSignal = (
	appId: string,
	onError: (error: unknown) => void
) => {
	OneSignal.setConsentRequired(true);
	OneSignal.initialize(appId);
	return connectOneSignal(
		{ setConsentGiven: (granted) => OneSignal.setConsentGiven(granted) },
		{ onError }
	);
};
```

Retain the returned handle for the app lifetime and await `ready`:

```ts
const oneSignalConsent = connectAppOneSignal(
	'YOUR_ONESIGNAL_APP_ID',
	reportError
);
await oneSignalConsent.ready;
```

Pass `{ category: 'functionality', onError }` to gate on `functionality` instead of `marketing`. Expo requires a custom native build with OneSignal's config plugin, not Expo Go.

## Handle reset and teardown

After resetting OneSignal or switching users, call `sync()` on Swift or Android, or `await oneSignalConsent.sync()` on React Native, to reapply current consent without writing a new consent record. Calling `stop()`, `close()`, or `disconnect()` passes `false` to `setConsentGiven` and unsubscribes.

## Check the integration

1. Launch with no saved choice. Confirm OneSignal logs that privacy consent is required and sends no registration requests.
2. Grant `marketing` (or your configured category). Confirm `setConsentGiven(true)` runs and the device registers with OneSignal.
3. Withdraw consent. Confirm `setConsentGiven(false)` runs and OneSignal stops sending updates.
4. Relaunch after both grant and refusal to verify persisted OneSignal consent matches Inth.

Complete mobile verification for [Swift](../frameworks/swift/verify.md), [Android](https://inth.com/docs/sdk/android/verify), or [React Native](https://inth.com/docs/sdk/react-native/verify) on real devices.
