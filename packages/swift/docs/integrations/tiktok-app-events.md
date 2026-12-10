---
title: TikTok App Events
description: Gate TikTok Business SDK tracking, Limited Data Use, and advertiser
  tracking on Inth consent in Swift, Kotlin, React Native, and Expo.
seoTitle: TikTok App Events mobile consent with Inth
seoDescription: Control TikTok Business SDK tracking, Limited Data Use, and
  advertiser tracking from Inth consent in Swift, Android, React Native, and
  Expo.
group: integrations
---

The bundled TikTok App Events helper in `InthApple`, `inth-android`, `@inth/react-native/integrations`, and `@inth/nitro-ui/integrations` enables TikTok Business SDK tracking only while consent allows it, and enables Limited Data Use otherwise. It defaults to `marketing` and adds no TikTok dependency. For websites, use the [TikTok Pixel helper](https://inth.com/docs/sdk/integrations/tiktok-pixel).

## What the helper changes

| Consent                               | TikTok SDK settings, in order                                            |
| ------------------------------------- | ------------------------------------------------------------------------ |
| Category denied, pending, or detached | Tracking off, advertiser tracking off (if supplied), Limited Data Use on |
| Category granted                      | Limited Data Use off, advertiser tracking on (if supplied), tracking on  |

On withdrawal, the helper runs every restricting callback even if an earlier one fails, and reports failures through `onError` on Android and React Native.

The helper does not request or set App Tracking Transparency. Request ATT separately from Inth consent.

## Before you start

Complete the [Swift](../frameworks/swift/quickstart.md), [Android](https://inth.com/docs/sdk/android/quickstart), or [React Native](https://inth.com/docs/sdk/react-native/quickstart) quickstart with `marketing` in your Inth policy and native configuration. Install the TikTok Business SDK for iOS, Android, or React Native separately.

Disable automatic tracking before initializing TikTok so nothing sends before this helper connects:

* On iOS, call `disableTracking()`, `disableAutomaticTracking()`, `disableInstallTracking()`, and `disableLaunchTracking()` on `TikTokConfig` before `TikTokBusiness.initializeSdk`.
* On Android, call `disableAutoStart()` and `disableAutoEvents()` on `TTConfig` before `TikTokBusinessSdk.initializeSdk`.

## Connect a Swift app

```swift title="TikTokConsentOwner.swift"
import InthApple
import InthCore
import TikTokBusinessSDK

final class TikTokConsentOwner {
    private let integration: TikTokAppEventsIntegration
    private var limitedDataUse = true

    init(core: ConsentCore) {
        integration = TikTokAppEventsIntegration(
            core: core,
            setTrackingEnabled: { TikTokBusiness.setTrackingEnabled($0) },
            setLimitedDataUse: { [weak self] limited in
                self?.limitedDataUse = limited
            }
        )
    }

    var isLimitedDataUse: Bool { limitedDataUse }
    func stop() { integration.cancel() }
    func syncAfterReset() { integration.sync() }
}
```

Pass `isLimitedDataUse` when tagging events or configuring TikTok Limited Data Use in your app's event wrapper. Supply `setAdvertiserTrackingEnabled` if your wrapper also toggles advertiser identifier collection.

## Connect an Android app

```kotlin title="TikTokConsent.kt"
import com.inth.android.integrations.TikTokAppEventsIntegration
import com.inth.core.Inth
import com.tiktok.TikTokBusinessSdk

fun connectTikTokConsent(
	setLimitedDataUse: (Boolean) -> Unit,
	onError: (Exception) -> Unit,
): TikTokAppEventsIntegration {
	val core = checkNotNull(Inth.current) { "Install Inth before connecting TikTok" }
	return TikTokAppEventsIntegration(
		core = core,
		setTrackingEnabled = { enabled ->
			if (enabled) TikTokBusinessSdk.startTrack() else TikTokBusinessSdk.stopTrack()
		},
		setLimitedDataUse = setLimitedDataUse,
		onError = onError,
	)
}
```

Retain the returned helper on your `Application`.

## Connect React Native or Expo

Copy the connection function into `tiktok-app-events-consent.ts`:

```ts title="tiktok-app-events-consent.ts"
import { connectTikTokAppEvents } from '@inth/react-native/integrations';
import type {
	ConsentIntegration,
	TikTokAppEventsClient,
} from '@inth/react-native/integrations';

export const connectAppTikTokAppEvents = (
	tiktok: TikTokAppEventsClient,
	onError: (error: unknown) => void
): ConsentIntegration => connectTikTokAppEvents(tiktok, { onError });
```

Connect your TikTok native wrapper in `tiktok-vendor.ts`:

```ts title="tiktok-vendor.ts"
import { connectAppTikTokAppEvents } from './tiktok-app-events-consent';
import { tiktokSdk } from './tiktok-native-bridge';

export const connectTikTokVendor = (onError: (error: unknown) => void) =>
	connectAppTikTokAppEvents(
		{
			setAdvertiserTrackingEnabled: (enabled) =>
				tiktokSdk.setAdvertiserTrackingEnabled(enabled),
			setLimitedDataUse: (limited) => tiktokSdk.setLimitedDataUse(limited),
			setTrackingEnabled: (enabled) => tiktokSdk.setTrackingEnabled(enabled),
		},
		onError
	);
```

Expo requires a custom development build, not Expo Go.

## Events your app logs

The helper controls SDK tracking and Limited Data Use flags. Guard events your app logs directly against current `marketing` consent before calling TikTok's track methods.

## Handle reset and teardown

Call `syncAfterReset()` on Swift, `sync()` on Android, or `await consent.sync()` on React Native to reapply current consent after reinitializing TikTok. Calling `stop()`, `close()`, or `await consent.disconnect()` turns tracking off, turns Limited Data Use on, and detaches the helper.

## Verify TikTok App Events

1. Launch with no saved choice. Confirm TikTok tracking stays disabled and Limited Data Use is enabled.
2. Grant `marketing`. Confirm Limited Data Use clears before tracking turns on.
3. Toggle `analytics` only. Confirm nothing changes.
4. Withdraw `marketing`. Confirm tracking turns off before Limited Data Use turns back on.

Complete mobile verification for [Swift](../frameworks/swift/verify.md), [Android](https://inth.com/docs/sdk/android/verify), or [React Native](https://inth.com/docs/sdk/react-native/verify) on real devices.
