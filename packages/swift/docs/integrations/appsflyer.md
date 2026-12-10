---
title: AppsFlyer
description: Start and stop AppsFlyer on Inth consent and send Google DMA
  consent data in Swift, Kotlin, React Native, and Expo.
seoTitle: AppsFlyer consent for mobile apps with Inth
seoDescription: Gate AppsFlyer SDK 6 on Inth consent and send Google DMA consent
  data in Swift, Android, React Native, and Expo apps.
group: integrations
---

The bundled AppsFlyer helper in `InthApple`, `inth-android`, and `@inth/react-native/integrations` keeps AppsFlyer stopped until the visitor grants its category, `marketing` by default, then sends Google DMA consent via [`setConsentData`](https://dev.appsflyer.com/hc/docs/android-send-consent-for-dma-compliance) and starts the SDK. Your app installs AppsFlyer separately. There is no web helper.

## What the helper changes

| Consent                                        | AppsFlyer calls                                                 |
| ---------------------------------------------- | --------------------------------------------------------------- |
| Category denied or pending                     | Stop the SDK, then send denied consent data                     |
| Category granted                               | Send consent data, then resume and start the SDK once per grant |
| Marketing changes while category stays granted | Send consent data only                                          |

DMA fields come from the [Consent Mode mapping](https://inth.com/docs/sdk/integrations/google-tag#how-categories-map-to-google-consent-types):

| `AppsFlyerConsent` field          | Source              |
| --------------------------------- | ------------------- |
| `isUserSubjectToGDPR`             | Your app            |
| `hasConsentForDataUsage`          | `adUserData`        |
| `hasConsentForAdsPersonalization` | `adPersonalization` |
| `hasConsentForAdStorage`          | `adStorage`         |

Supply `isUserSubjectToGDPR` from your own region logic because Inth's policy model controls how you prompt, not which law applies. If unknown, `true` is the safer value because it restricts what AppsFlyer shares.

## Before you start

Complete the [Swift](../frameworks/swift/quickstart.md), [Android](https://inth.com/docs/sdk/android/quickstart), or [React Native](https://inth.com/docs/sdk/react-native/quickstart) quickstart and add `marketing` to your Inth policy and native config. Install AppsFlyer **6.16 to 6.x** using its [iOS](https://dev.appsflyer.com/hc/docs/ios-send-consent-for-dma-compliance), [Android](https://dev.appsflyer.com/hc/docs/android-sdk-reference-appsflyerconsent), or [React Native](https://dev.appsflyer.com/hc/docs/rn_cmp) guide. For SDK 7, see [AppsFlyer 7](#appsflyer-7).

Initialize AppsFlyer without calling `start`. The helper calls `stop(false)` before `start` when resuming after a stop. Leave `enableTCFDataCollection` disabled because AppsFlyer prefers manual consent data when both exist.

## Connect a Swift app

Configure `AppsFlyerLib.shared()` with your dev key and app ID, then create and retain `AppsFlyerConsentOwner` for the app lifetime. Pass `category: .analytics` if you classify attribution as analytics:

```swift title="AppsFlyerConsentOwner.swift"
import AppsFlyerLib
import InthApple
import InthCore

final class AppsFlyerConsentOwner {
    private let integration: AppsFlyerIntegration

    init(core: ConsentCore, subjectToGDPR: Bool) {
        integration = AppsFlyerIntegration(
            core: core,
            setConsentData: { consent in
                AppsFlyerLib.shared().setConsentData(AppsFlyerConsent(
                    isUserSubjectToGDPR: NSNumber(value: subjectToGDPR),
                    hasConsentForDataUsage: NSNumber(value: consent.adUserData),
                    hasConsentForAdsPersonalization: NSNumber(value: consent.adPersonalization),
                    hasConsentForAdStorage: NSNumber(value: consent.adStorage)
                ))
            },
            setStopped: { AppsFlyerLib.shared().isStopped = $0 },
            start: { AppsFlyerLib.shared().start() }
        )
    }

    func stop() { integration.cancel() }
    func syncAfterReset() { integration.sync() }
}
```

## Automatic setup on Android

Inth can connect AppsFlyer SDK 6 with configuration alone. Declare `appsFlyer` inside `<application>`:

```xml title="AndroidManifest.xml"
<meta-data
	android:name="com.inth.INTEGRATIONS"
	android:value="appsFlyer" />
```

If you install Inth in code instead of from the manifest, pass the same choice to `NativeConfig`:

```kotlin
InthAndroid.install(
	this,
	NativeConfig(
		projectUrl = "https://your-project.inth.app",
		automaticIntegrations = setOf(AutomaticIntegration.APPS_FLYER),
	),
)
```

In `Application.onCreate`, call `AppsFlyerLib.getInstance().init(devKey, listener, this)` and do not call `start`. Once `onCreate` has returned, before your first activity starts, Inth runs the same helper as [Connect an Android app](#connect-an-android-app) with `setConsentData`, `stop(Boolean, Context)` and `start(Context)`. Inth supplies the EEA flag: `true` when an IAB TCF policy applies, or when the country Inth resolved for your policy is in the EEA (the 27 EU member states, Iceland, Liechtenstein and Norway) or is unknown; `false` for any other known country, including the United Kingdom and Switzerland. The manual helper can use the same rule through `GoogleDmaRegion.isEea(core)`. AppsFlyer SDK 7 is not supported: Inth logs a warning and leaves AppsFlyer alone.

Inth adds no AppsFlyer dependency. If the AppsFlyer SDK is not in the app, or its version is not supported, Inth logs one warning under the `inth` tag and starts without it. List several ids separated by commas, such as `firebaseAnalytics,appsFlyer`. The `inth-android` consumer R8 rules keep the AppsFlyer members Inth calls, so minified builds work. Use the automatic setup or the manual helper below, not both.

## Automatic setup on iOS

Inth can drive AppsFlyer iOS SDK 6.16 or later 6.x for you with no helper code. It calls `isStopped`, `start`, and `setConsentData` with the same mapping and order as the helper above. Inth does not drive AppsFlyer 7 and logs a warning for it; see [AppsFlyer 7](#appsflyer-7).

In a Swift app, add the id to your configuration before you install Inth:

```swift
var configuration = InthAppleConfiguration(projectURL: "https://your-project.inth.app")
configuration.automaticIntegrations = [.appsFlyer]
let core = try InthApple.install(configuration)
```

In bare React Native on iOS, list the id in the `com.inth.integrations` array in `Info.plist`, then rebuild the native app. In Expo, use the plugin's `integrations` option instead (see [Automatic setup in Expo](#automatic-setup-in-expo)); it writes this key for you:

```xml title="Info.plist"
<key>com.inth.integrations</key>
<array>
	<string>appsFlyer</string>
</array>
```

Inth looks for the AppsFlyer SDK in your app at runtime and does not link it. If the SDK is missing, or is a version Inth does not drive, Inth logs one warning and connects nothing. Inth keeps the connection for the life of the app, so do not also create the helper yourself. Other ids are `firebaseAnalytics`, `appsFlyer`, `adjust`, `branch`, and `singular`; unknown ids are logged and ignored.

Set `appsFlyerDevKey` and `appleAppID` before you install Inth, and do not call `start()` yourself. In React Native, initialize AppsFlyer without starting it, as in [Before you start](#before-you-start). AppsFlyer stays stopped while consent is denied or pending.

Inth supplies the EEA flag for you. It is `true` when the IAB TCF policy applies (`IABTCF_gdprApplies` is `1`), `true` when the country the policy was resolved for is in the EEA (the 27 EU countries, Iceland, Liechtenstein, and Norway, but not the UK or Switzerland), `true` when the country is unknown, and `false` otherwise. When the flag changes, such as when the backend resolves the country after launch, Inth sends consent again. To use the same rule with the manual helper, call `GoogleDMARegion.isEEA(core:)`.

## Connect an Android app

Call `AppsFlyerLib.getInstance().init(...)` without `start`, then connect and retain the helper on your `Application`:

```kotlin title="AppsFlyerConsent.kt"
import android.content.Context
import com.appsflyer.AppsFlyerConsent
import com.appsflyer.AppsFlyerLib
import com.inth.android.integrations.AppsFlyerIntegration
import com.inth.core.Inth

fun connectAppsFlyerConsent(
	context: Context,
	subjectToGdpr: Boolean,
	onError: (Exception) -> Unit,
): AppsFlyerIntegration {
	val core = checkNotNull(Inth.current) { "Install Inth before connecting AppsFlyer" }
	val appsFlyer = AppsFlyerLib.getInstance()
	return AppsFlyerIntegration(
		core = core,
		setConsentData = { consent ->
			appsFlyer.setConsentData(
				AppsFlyerConsent(subjectToGdpr, consent.adUserData, consent.adPersonalization, consent.adStorage),
			)
		},
		stop = { stopped -> appsFlyer.stop(stopped, context) },
		start = { appsFlyer.start(context) },
		onError = onError,
	)
}
```

## Connect React Native or Expo

Copy the connection function into `appsflyer-consent.ts`:

```ts title="appsflyer-consent.ts"
import { connectAppsFlyer } from '@inth/react-native/integrations';
import type {
	AppsFlyerClient,
	ConsentIntegration,
} from '@inth/react-native/integrations';

export const connectAppAppsFlyer = (
	appsFlyer: AppsFlyerClient,
	onError: (error: unknown) => void
): ConsentIntegration => connectAppsFlyer(appsFlyer, { onError });
```

Initialize `react-native-appsflyer` with `manualStart: true`, then wrap it in `appsflyer-vendor.ts`:

```ts title="appsflyer-vendor.ts"
import appsFlyer, { AppsFlyerConsent } from 'react-native-appsflyer';

import { connectAppAppsFlyer } from './appsflyer-consent';

export const connectAppsFlyerVendor = (
	subjectToGdpr: boolean,
	onError: (error: unknown) => void
) =>
	connectAppAppsFlyer(
		{
			setConsentData: ({ adUserData, adPersonalization, adStorage }) =>
				appsFlyer.setConsentData(
					new AppsFlyerConsent(
						subjectToGdpr,
						adUserData,
						adPersonalization,
						adStorage
					)
				),
			start: () => appsFlyer.startSdk(),
			stop: (isStopped) => appsFlyer.stop(isStopped),
		},
		onError
	);
```

JavaScript connects after native startup. Expo requires AppsFlyer's config plugin and a custom native build, not Expo Go.

## Automatic setup in Expo

Add `integrations` to Inth's config plugin:

```json title="app.json"
{
	"plugins": [
		[
			"@inth/react-native",
			{
				"projectUrl": "https://your-project.inth.app",
				"integrations": ["appsFlyer"]
			}
		]
	]
}
```

Prebuild writes `com.inth.INTEGRATIONS` to the Android manifest and the `com.inth.integrations` array to `Info.plist`. It refuses an unknown id, and removes both keys when you remove the option. On Android, the native SDK connects the vendor at launch, before JavaScript runs, so you do not need the JavaScript connection function above. Inth connects AppsFlyer on Android before JavaScript runs, but `react-native-appsflyer` initializes AppsFlyer from JavaScript, so the automatic AppsFlyer integration needs AppsFlyer initialized natively in `MainApplication.onCreate`. Without that, keep the JavaScript connection function.

## AppsFlyer 7

Stay on AppsFlyer 6 with this helper for now. AppsFlyer 7 breaks the snippets above:

* `react-native-appsflyer` 7 removes `AppsFlyerConsent` and `initSdk`, switches to object arguments like `stop({ shouldStop })` and `setConsentData({ ... })`, and requires React Native's New Architecture.
* Android SDK 7 drops `Context` from `start()` and moves `AppsFlyerConsent` to `com.appsflyer.share`.
* On all three platforms, SDK 7 starts a session only when `start` runs after its session-ready listener fires, and coordinating that with the Inth helper is untested.

See AppsFlyer's [Android](https://dev.appsflyer.com/hc/docs/migrate-android-sdk-to-v7) and [iOS](https://dev.appsflyer.com/hc/docs/migrate-ios-sdk-to-v7) v7 migration guides and the [React Native 7 release notes](https://github.com/AppsFlyerSDK/appsflyer-react-native-plugin/releases/tag/v7.0.2).

## Handle reset and teardown

Call `syncAfterReset()` on Swift, `sync()` on Android, or `await appsFlyerConsent.sync()` on React Native only after resetting AppsFlyer, because `sync()` restarts the SDK when allowed. Calling `stop()`, `close()`, or `disconnect()` stops the SDK without deleting previously sent data. On withdrawal, Inth runs both stop and denied consent updates even if one throws, reporting errors to `onError`.

## Check the integration

1. Launch with no saved choice. Confirm AppsFlyer reports stopped and sends no launch.
2. Grant `marketing`. Check AppsFlyer debug logs for `consent_data` with `ad_user_data_enabled` and `ad_personalization_enabled` set to `true`, followed by a launch.
3. With `category` set to `analytics`, grant `analytics` and then toggle `marketing`. Confirm consent data updates without a second launch.
4. Withdraw consent. Confirm AppsFlyer stops.

Checked against `react-native-appsflyer` `6.18.0`, `af-android-sdk` `6.18.3`, and `AppsFlyerLib` `6.18.1`. Complete mobile verification for [Swift](../frameworks/swift/verify.md), [Android](https://inth.com/docs/sdk/android/verify), or [React Native](https://inth.com/docs/sdk/react-native/verify) on real devices.
