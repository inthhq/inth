---
title: Adjust
description: Gate the Adjust mobile SDK on Inth consent and send Google DMA
  third-party sharing in Swift, Kotlin, React Native, and Expo.
seoTitle: Adjust consent for mobile apps with Inth
seoDescription: Enable and disable Adjust from Inth consent and send Google DMA
  third-party sharing in Swift, Android, React Native, and Expo apps.
group: integrations
---

The bundled Adjust helper in `InthApple`, `inth-android`, and `@inth/react-native/integrations` keeps Adjust disabled until the visitor grants its category, `marketing` by default, then enables Adjust and sends [third-party sharing](https://dev.adjust.com/en/sdk/android/features/privacy) with Google's `google_dma` options. Your app installs Adjust separately. There is no web helper.

## What the helper changes

| Consent                                        | Adjust calls                                        |
| ---------------------------------------------- | --------------------------------------------------- |
| Category denied or pending                     | `disable()`                                         |
| Category granted                               | `enable()` once per grant, then third-party sharing |
| Marketing changes while category stays granted | Third-party sharing only                            |

Adjust sends nothing while disabled, drops calls made while disabled, and persists the disabled state across launches. The helper enables Adjust before sending sharing and skips sharing on withdrawal.

DMA values come from the [Consent Mode mapping](https://inth.com/docs/sdk/integrations/google-tag#how-categories-map-to-google-consent-types):

| Third-party sharing field         | Source              |
| --------------------------------- | ------------------- |
| Sharing enabled                   | `adUserData`        |
| `google_dma` `eea`                | Your app            |
| `google_dma` `ad_personalization` | `adPersonalization` |
| `google_dma` `ad_user_data`       | `adUserData`        |

Supply `eea` from your own region logic because Inth's policy model controls how you prompt, not where the user is located. Send `"1"` only for EEA users.

## Before you start

Complete the [Swift](../frameworks/swift/quickstart.md), [Android](https://inth.com/docs/sdk/android/quickstart), or [React Native](https://inth.com/docs/sdk/react-native/quickstart) quickstart and add `marketing` to your Inth policy and native config. Install Adjust SDK v5 using its [iOS](https://dev.adjust.com/en/sdk/ios/features/privacy), [Android](https://dev.adjust.com/en/sdk/android/features/privacy), or [React Native](https://dev.adjust.com/en/sdk/react-native/features/privacy) guide.

Connect the helper **before** `Adjust.initSdk`. Adjust queues pre-init `disable`, `enable`, and third-party sharing calls and applies them at startup so the first session follows consent.

## Connect a Swift app

```swift title="AdjustConsentOwner.swift"
import AdjustSdk
import InthApple
import InthCore

final class AdjustConsentOwner {
    private let integration: AdjustIntegration

    init(core: ConsentCore, inEEA: Bool) {
        integration = AdjustIntegration(
            core: core,
            enable: { Adjust.enable() },
            disable: { Adjust.disable() },
            trackThirdPartySharing: { consent in
                guard let sharing = ADJThirdPartySharing(isEnabled: NSNumber(value: consent.adUserData)) else { return }
                sharing.addGranularOption("google_dma", key: "eea", value: inEEA ? "1" : "0")
                sharing.addGranularOption("google_dma", key: "ad_personalization", value: consent.adPersonalization ? "1" : "0")
                sharing.addGranularOption("google_dma", key: "ad_user_data", value: consent.adUserData ? "1" : "0")
                Adjust.trackThirdPartySharing(sharing)
            }
        )
    }

    func stop() { integration.cancel() }
    func syncAfterReset() { integration.sync() }
}
```

Create and retain the owner for the app lifetime before calling `Adjust.initSdk`.

## Automatic setup on Android

Inth can connect Adjust SDK v5 with configuration alone. Declare `adjust` inside `<application>`:

```xml title="AndroidManifest.xml"
<meta-data
	android:name="com.inth.INTEGRATIONS"
	android:value="adjust" />
```

If you install Inth in code instead of from the manifest, pass the same choice to `NativeConfig`:

```kotlin
InthAndroid.install(
	this,
	NativeConfig(
		projectUrl = "https://your-project.inth.app",
		automaticIntegrations = setOf(AutomaticIntegration.ADJUST),
	),
)
```

Inth connects Adjust as soon as it starts, before your `Adjust.initSdk(config)` call, and runs the same helper as [Connect an Android app](#connect-an-android-app) with `Adjust.enable()`, `Adjust.disable()` and `Adjust.trackThirdPartySharing` with the `google_dma` options. Inth supplies the EEA flag: `true` when an IAB TCF policy applies, or when the country Inth resolved for your policy is in the EEA (the 27 EU member states, Iceland, Liechtenstein and Norway) or is unknown; `false` for any other known country, including the United Kingdom and Switzerland. The manual helper can use the same rule through `GoogleDmaRegion.isEea(core)`. Adjust SDK v4 is not supported: Inth logs a warning and leaves Adjust alone.

Inth adds no Adjust dependency. If the Adjust SDK is not in the app, or its version is not supported, Inth logs one warning under the `inth` tag and starts without it. List several ids separated by commas, such as `firebaseAnalytics,appsFlyer`. The `inth-android` consumer R8 rules keep the Adjust members Inth calls, so minified builds work. Use the automatic setup or the manual helper below, not both.

## Automatic setup on iOS

Inth can drive Adjust iOS SDK v5 for you with no helper code. It calls `Adjust.enable`, `Adjust.disable`, and `Adjust.trackThirdPartySharing` with the `google_dma` options and the same order as the helper above. Inth does not drive Adjust v4 and logs a warning for it.

In a Swift app, add the id to your configuration before you install Inth:

```swift
var configuration = InthAppleConfiguration(projectURL: "https://your-project.inth.app")
configuration.automaticIntegrations = [.adjust]
let core = try InthApple.install(configuration)
```

In bare React Native on iOS, list the id in the `com.inth.integrations` array in `Info.plist`, then rebuild the native app. In Expo, use the plugin's `integrations` option instead (see [Automatic setup in Expo](#automatic-setup-in-expo)); it writes this key for you:

```xml title="Info.plist"
<key>com.inth.integrations</key>
<array>
	<string>adjust</string>
</array>
```

Inth looks for the Adjust SDK in your app at runtime and does not link it. If the SDK is missing, or is a version Inth does not drive, Inth logs one warning and connects nothing. Inth keeps the connection for the life of the app, so do not also create the helper yourself. Other ids are `firebaseAnalytics`, `appsFlyer`, `adjust`, `branch`, and `singular`; unknown ids are logged and ignored.

Install Inth before `Adjust.initSdk`, so the first session follows consent.

Inth supplies the EEA flag for you. It is `true` when the IAB TCF policy applies (`IABTCF_gdprApplies` is `1`), `true` when the country the policy was resolved for is in the EEA (the 27 EU countries, Iceland, Liechtenstein, and Norway, but not the UK or Switzerland), `true` when the country is unknown, and `false` otherwise. When the flag changes, such as when the backend resolves the country after launch, Inth sends consent again. To use the same rule with the manual helper, call `GoogleDMARegion.isEEA(core:)`.

## Connect an Android app

```kotlin title="AdjustConsent.kt"
import com.adjust.sdk.Adjust
import com.adjust.sdk.AdjustThirdPartySharing
import com.inth.android.integrations.AdjustIntegration
import com.inth.core.Inth

fun connectAdjustConsent(inEea: Boolean, onError: (Exception) -> Unit): AdjustIntegration {
	val core = checkNotNull(Inth.current) { "Install Inth before connecting Adjust" }
	val flag = { granted: Boolean -> if (granted) "1" else "0" }
	return AdjustIntegration(
		core = core,
		enable = Adjust::enable,
		disable = Adjust::disable,
		trackThirdPartySharing = { consent ->
			val sharing = AdjustThirdPartySharing(consent.adUserData)
			sharing.addGranularOption("google_dma", "eea", flag(inEea))
			sharing.addGranularOption("google_dma", "ad_personalization", flag(consent.adPersonalization))
			sharing.addGranularOption("google_dma", "ad_user_data", flag(consent.adUserData))
			Adjust.trackThirdPartySharing(sharing)
		},
		onError = onError,
	)
}
```

Call this in `Application.onCreate` before `Adjust.initSdk(config)` and retain the returned helper on the `Application`.

## Connect React Native or Expo

Copy the connection function into `adjust-consent.ts`:

```ts title="adjust-consent.ts"
import { connectAdjust } from '@inth/react-native/integrations';
import type {
	AdjustClient,
	ConsentIntegration,
} from '@inth/react-native/integrations';

export const connectAppAdjust = (
	adjust: AdjustClient,
	onError: (error: unknown) => void
): ConsentIntegration => connectAdjust(adjust, { onError });
```

Wrap `react-native-adjust` in `adjust-vendor.ts`:

```ts title="adjust-vendor.ts"
import { Adjust, AdjustThirdPartySharing } from 'react-native-adjust';

import { connectAppAdjust } from './adjust-consent';

const flag = (granted: boolean) => (granted ? '1' : '0');

export const connectAdjustVendor = (
	inEea: boolean,
	onError: (error: unknown) => void
) =>
	connectAppAdjust(
		{
			disable: () => Adjust.disable(),
			enable: () => Adjust.enable(),
			trackThirdPartySharing: ({ adUserData, adPersonalization }) => {
				const sharing = new AdjustThirdPartySharing(adUserData);
				sharing.addGranularOption('google_dma', 'eea', flag(inEea));
				sharing.addGranularOption(
					'google_dma',
					'ad_personalization',
					flag(adPersonalization)
				);
				sharing.addGranularOption(
					'google_dma',
					'ad_user_data',
					flag(adUserData)
				);
				Adjust.trackThirdPartySharing(sharing);
			},
		},
		onError
	);
```

Call this before `Adjust.initSdk`. Because JavaScript runs after native startup, Adjust relies on its persisted disabled state from prior launches until JS connects. Expo requires a custom native build, not Expo Go.

## Automatic setup in Expo

Add `integrations` to Inth's config plugin:

```json title="app.json"
{
	"plugins": [
		[
			"@inth/react-native",
			{
				"projectUrl": "https://your-project.inth.app",
				"integrations": ["adjust"]
			}
		]
	]
}
```

Prebuild writes `com.inth.INTEGRATIONS` to the Android manifest and the `com.inth.integrations` array to `Info.plist`. It refuses an unknown id, and removes both keys when you remove the option. On Android, the native SDK connects the vendor at launch, before JavaScript runs, so you do not need the JavaScript connection function above. Adjust queues the calls Inth makes before `react-native-adjust` runs `Adjust.initSdk`, so the first session follows consent.

## Handle reset and teardown

Call `syncAfterReset()` on Swift, `sync()` on Android, or `await adjustConsent.sync()` on React Native to re-enable Adjust when allowed and resend third-party sharing. Calling `stop()`, `close()`, or `disconnect()` disables Adjust without deleting data. For permanent erasure, call Adjust's `gdprForgetMe`.

## Check the integration

1. Launch with no saved choice. Confirm `Adjust.isEnabled` returns `false` and no session reaches Adjust.
2. Grant `marketing`. Confirm a third-party sharing package with `google_dma` values set to `1`, followed by session requests.
3. Withdraw `marketing`. Confirm Adjust disables and sends nothing further.
4. Relaunch after withdrawal. Confirm Adjust starts disabled.

Checked against `react-native-adjust` `5.8.1`, `adjust-android` `5.8.1`, and Adjust iOS `5.8.1`. Complete mobile verification for [Swift](../frameworks/swift/verify.md), [Android](https://inth.com/docs/sdk/android/verify), or [React Native](https://inth.com/docs/sdk/react-native/verify) on real devices.
