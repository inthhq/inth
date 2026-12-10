---
title: RevenueCat
description: Gate RevenueCat device identifier collection and ad attribution
  attributes on Inth consent in Swift, Kotlin, React Native, and Expo.
seoTitle: RevenueCat consent for mobile apps with Inth
seoDescription: Keep RevenueCat purchases running while gating
  collectDeviceIdentifiers and attribution attributes on Inth consent in Swift,
  Android, React Native, and Expo.
group: integrations
lastModified: "2026-12-09T20:30:05Z"
lastAuthor: Kaylee
---

The bundled RevenueCat helper in `InthApple`, `inth-android`, `@inth/react-native/integrations`, and `@inth/nitro-ui/integrations` gates `collectDeviceIdentifiers()` and attribution subscriber attributes on an optional consent category (`marketing` by default) while leaving core purchases ungated. Your app installs RevenueCat separately. There is no web helper.

## What stays ungated vs gated

Core billing (`Purchases.configure`, fetching offerings, making purchases, checking entitlements, and restoring purchases) is `necessary` to deliver the paid product the user requested. Do not block `Purchases.configure` behind consent.

Optional device identifiers (`$idfa`, `$idfv`, `$gpsAdId`, `$androidId`) and ad attribution partner IDs (`$adjustId`, `$appsflyerId`, `$fbAnonymousId`) are forwarded by RevenueCat to downstream ad and analytics partners. Gate those calls with this helper.

| Consent                               | RevenueCat calls                                                            |
| ------------------------------------- | --------------------------------------------------------------------------- |
| Category pending or denied at startup | Clear device identifier and attribution attributes                          |
| Category granted                      | Call `collectDeviceIdentifiers()` (and set partner attribution IDs if used) |
| Category withdrawn or closed          | Clear device identifier and attribution attributes                          |

## Before you start

Complete the [Swift](../frameworks/swift/quickstart.md), [Android](https://inth.com/docs/sdk/android/quickstart), or [React Native](https://inth.com/docs/sdk/react-native/quickstart) quickstart and add `marketing` (or `analytics` if you use device identifiers only for analytics) to your Inth policy and native config.

Configure RevenueCat as normal at launch, and remove any unconditional `collectDeviceIdentifiers()` call so this helper owns it. App Tracking Transparency stays separate from consent; on iOS, `$idfa` is still zeroed unless the user also grants ATT.

## Connect a Swift app

```swift title="RevenueCatConsentOwner.swift"
import InthApple
import InthCore
import RevenueCat

final class RevenueCatConsentOwner {
    private let integration: RevenueCatIntegration

    init(core: ConsentCore) {
        integration = RevenueCatIntegration(
            core: core,
            collectDeviceIdentifiers: {
                Purchases.shared.attribution.collectDeviceIdentifiers()
            },
            clearDeviceIdentifiers: {
                Purchases.shared.attribution.setAttributes([
                    "$idfa": "",
                    "$idfv": "",
                ])
            }
        )
    }

    func stop() { integration.cancel() }
    func syncAfterAccountChange() { integration.sync() }
}
```

Pass `category: .analytics` if your privacy policy classifies device identifier collection under analytics instead of marketing.

## Connect an Android app

```kotlin title="RevenueCatConsent.kt"
import com.inth.android.integrations.RevenueCatIntegration
import com.inth.core.Inth
import com.revenuecat.purchases.Purchases

fun connectRevenueCatConsent(onError: (Exception) -> Unit): RevenueCatIntegration {
	val core = checkNotNull(Inth.current) { "Install Inth before connecting RevenueCat" }
	return RevenueCatIntegration(
		core = core,
		collectDeviceIdentifiers = {
			Purchases.sharedInstance.collectDeviceIdentifiers()
		},
		clearDeviceIdentifiers = {
			Purchases.sharedInstance.setAttributes(
				mapOf(
					"\$gpsAdId" to "",
					"\$androidId" to "",
				),
			)
		},
		onError = onError,
	)
}
```

Pass `category = ConsentCategory.ANALYTICS` if you gate attribution under analytics.

## Connect React Native or Expo

```ts title="revenuecat-consent.ts"
import { connectRevenueCat } from '@inth/react-native/integrations';
import Purchases from 'react-native-purchases';

export const connectAppRevenueCat = (onError: (error: unknown) => void) =>
	connectRevenueCat(
		{
			clearDeviceIdentifiers: () =>
				Purchases.setAttributes({
					$androidId: null,
					$gpsAdId: null,
					$idfa: null,
					$idfv: null,
				}),
			collectDeviceIdentifiers: () => Purchases.collectDeviceIdentifiers(),
		},
		{ onError }
	);
```

Call `connectAppRevenueCat` once after `Purchases.configure(...)`, retain the handle for the app lifetime, and await `ready`:

```ts
const revenueCatConsent = connectAppRevenueCat(reportError);
await revenueCatConsent.ready;
```

Pass `{ category: 'analytics', onError }` to gate on `analytics` instead of `marketing`. Expo requires a custom native build, not Expo Go.

## Handle login, logout, and teardown

RevenueCat subscriber attributes attach to the active app user ID. After `Purchases.logIn` or `Purchases.logOut`, call `syncAfterAccountChange()` on Swift, `sync()` on Android, or `await revenueCatConsent.sync()` on React Native to reapply current consent without writing a new consent record.

Calling `stop()`, `close()`, or `disconnect()` clears device identifiers and unsubscribes. Core purchases keep working.

## Check the integration

1. Launch with no saved choice. Confirm offerings and purchases work while `$idfa`, `$idfv`, `$gpsAdId`, and `$androidId` stay empty on the RevenueCat customer record.
2. Grant `marketing` (or your configured category). Confirm `collectDeviceIdentifiers()` runs and populates device identifiers.
3. Withdraw consent. Confirm `setAttributes` clears the stored device identifier attributes while active entitlements remain intact.
4. Sign in or switch users with `logIn`, call `sync()`, and confirm the new customer matches current consent.

Complete mobile verification for [Swift](../frameworks/swift/verify.md), [Android](https://inth.com/docs/sdk/android/verify), or [React Native](https://inth.com/docs/sdk/react-native/verify) on real devices.
