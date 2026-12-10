---
title: AppLovin MAX
description: Sync AppLovin MAX hasUserConsent and doNotSell flags with Inth
  marketing consent, opt-out, and GPP state in Swift, Kotlin, React Native, and
  Expo.
seoTitle: AppLovin MAX consent for mobile apps with Inth
seoDescription: Drive AppLovin MAX setHasUserConsent and setDoNotSell from Inth
  marketing consent, opt-out, and GPP state in Swift, Android, React Native, and
  Expo.
group: integrations
---

The bundled AppLovin MAX helper in `InthApple`, `inth-android`, `@inth/react-native/integrations`, and `@inth/nitro-ui/integrations` keeps AppLovin MAX's `setHasUserConsent` and `setDoNotSell` flags aligned with `marketing` consent, US opt-out state, and GPP signals. Your app installs AppLovin MAX separately. There is no web helper.

## What the helper changes

| Consent, opt-out, or GPP state                         | AppLovin MAX calls, in order                               |
| ------------------------------------------------------ | ---------------------------------------------------------- |
| `marketing` pending, denied, or detached               | `setHasUserConsent(false)`, then `setDoNotSell(true)`      |
| `marketing` granted, no opt-out or GPP+GPC signal      | `setDoNotSell(false)`, then `setHasUserConsent(true)`      |
| `marketing` granted, opt-out honored or GPP+GPC active | `setDoNotSell(true)` (keeping `hasUserConsent` as granted) |

On restriction, both callbacks run even if the first fails on Android and React Native, and failures go to `onError`.

### IAB TCF, GPP, and ATT caveats

* **EEA, UK, and Switzerland (IAB TCF).** AppLovin MAX reads `IABTCF_*` keys from `UserDefaults` on iOS and default `SharedPreferences` on Android. `setHasUserConsent` does not replace a TC string where IAB TCF applies. Under an IAB policy, Inth's native core writes the `IABTCF_*` keys directly. See mobile IAB for [Swift](../frameworks/swift/iab.md), [Android](https://inth.com/docs/sdk/android/iab), or [React Native](https://inth.com/docs/sdk/react-native/iab).
* **US state privacy (GPP).** When GPP is enabled on your Inth core, native writes `IABGPP_*` keys alongside this helper's `setDoNotSell` flag. See mobile GPP for [Swift](../frameworks/swift/gpp.md), [Android](https://inth.com/docs/sdk/android/gpp), or [React Native](https://inth.com/docs/sdk/react-native/gpp).
* **App Tracking Transparency (ATT).** This helper does not request or set ATT. AppLovin MAX reads ATT status from the OS on iOS; request ATT separately from Inth consent.

## Before you start

Complete the [Swift](../frameworks/swift/quickstart.md), [Android](https://inth.com/docs/sdk/android/quickstart), or [React Native](https://inth.com/docs/sdk/react-native/quickstart) quickstart and add `marketing` to your Inth policy and native configuration. Install AppLovin MAX for iOS, Android, or `react-native-applovin-max` separately.

Connect this helper before initializing AppLovin MAX or loading the first ad.

## Connect a Swift app

```swift title="AppLovinConsentOwner.swift"
import AppLovinSDK
import InthApple
import InthCore

final class AppLovinConsentOwner {
    private let integration: AppLovinMaxIntegration

    init(core: ConsentCore) {
        integration = AppLovinMaxIntegration(
            core: core,
            setHasUserConsent: { ALPrivacySettings.setHasUserConsent($0) },
            setDoNotSell: { ALPrivacySettings.setDoNotSell($0) }
        )
    }

    func stop() { integration.cancel() }
    func syncAfterReset() { integration.sync() }
}
```

## Connect an Android app

```kotlin title="AppLovinConsent.kt"
import android.content.Context
import com.applovin.sdk.AppLovinPrivacySettings
import com.inth.android.integrations.AppLovinMaxIntegration
import com.inth.core.Inth

fun connectAppLovinConsent(
	context: Context,
	onError: (Exception) -> Unit,
): AppLovinMaxIntegration {
	val core = checkNotNull(Inth.current) { "Install Inth before connecting AppLovin MAX" }
	return AppLovinMaxIntegration(
		core = core,
		setHasUserConsent = { AppLovinPrivacySettings.setHasUserConsent(it, context) },
		setDoNotSell = { AppLovinPrivacySettings.setDoNotSell(it, context) },
		onError = onError,
	)
}
```

Retain the returned helper on your `Application`.

## Connect React Native or Expo

Copy the connection function into `applovin-max-consent.ts`:

```ts title="applovin-max-consent.ts"
import { connectAppLovinMax } from '@inth/react-native/integrations';
import type {
	AppLovinMaxClient,
	ConsentIntegration,
} from '@inth/react-native/integrations';

export const connectAppAppLovinMax = (
	applovin: AppLovinMaxClient,
	onError: (error: unknown) => void
): ConsentIntegration => connectAppLovinMax(applovin, { onError });
```

Wrap `react-native-applovin-max` in `applovin-max-vendor.ts`:

```ts title="applovin-max-vendor.ts"
import AppLovinMAX from 'react-native-applovin-max';

import { connectAppAppLovinMax } from './applovin-max-consent';

export const connectAppLovinVendor = (onError: (error: unknown) => void) =>
	connectAppAppLovinMax(
		{
			setDoNotSell: (doNotSell) => AppLovinMAX.setDoNotSell(doNotSell),
			setHasUserConsent: (hasConsent) =>
				AppLovinMAX.setHasUserConsent(hasConsent),
		},
		onError
	);
```

Await `ready` before calling `AppLovinMAX.initialize`. Expo requires a development build, not Expo Go.

## Handle reset and teardown

Call `syncAfterReset()` on Swift, `sync()` on Android, or `await consent.sync()` on React Native to reapply both flags without recording a choice. Calling `stop()`, `close()`, or `await consent.disconnect()` sets `hasUserConsent` to `false`, sets `doNotSell` to `true`, and detaches the helper. Already-loaded ads keep the settings they were requested with.

## Verify AppLovin MAX

1. Launch under an opt-in policy with no saved choice. Confirm `hasUserConsent` is `false` and `doNotSell` is `true`.
2. Grant `marketing`. Confirm `setDoNotSell(false)` runs before `setHasUserConsent(true)`.
3. Withdraw `marketing`. Confirm `setHasUserConsent(false)` runs before `setDoNotSell(true)`.
4. Launch under a US state opt-out policy and exercise opt-out. Confirm `setDoNotSell(true)` runs immediately, and opting back in clears `doNotSell`.
5. Toggle `analytics` only. Confirm neither flag changes.

Complete mobile verification for [Swift](../frameworks/swift/verify.md), [Android](https://inth.com/docs/sdk/android/verify), or [React Native](https://inth.com/docs/sdk/react-native/verify) on real devices.
