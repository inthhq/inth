---
title: Branch
description: Set Branch attribution levels and Google DMA parameters from Inth
  consent in Swift, Kotlin, React Native, and Expo while keeping deep links
  working.
seoTitle: Branch consent for mobile apps with Inth
seoDescription: Drive Branch consumer protection attribution levels and Google
  DMA parameters from Inth consent in Swift, Android, React Native, and Expo.
group: integrations
---

The bundled Branch helper in `InthApple`, `inth-android`, and `@inth/react-native/integrations` maps `marketing` and `analytics` consent to Branch's [consumer protection attribution level](https://help.branch.io/developer-hub/honoring-opt-out-of-processing-requests) and sends Google DMA parameters through `setDMAParamsForEEA`. Even at `NONE`, Branch resolves deterministic deep links so your app keeps working without consent. Your app installs Branch separately. There is no web helper.

## What the helper changes

| Consent                | Attribution level                                                      |
| ---------------------- | ---------------------------------------------------------------------- |
| Marketing granted      | `FULL`: advertising and device identifiers                             |
| Only analytics granted | `MINIMAL`: device identifiers for analytics, no advertising frameworks |
| Neither, or pending    | `NONE`: deterministic deep linking only                                |

When the level increases, the helper sends DMA parameters first. When the level drops, it lowers the attribution level first. DMA values come from the [Consent Mode mapping](https://inth.com/docs/sdk/integrations/google-tag#how-categories-map-to-google-consent-types):

| `setDMAParamsForEEA` argument | Source              |
| ----------------------------- | ------------------- |
| `eeaRegion`                   | Your app            |
| `adPersonalizationConsent`    | `adPersonalization` |
| `adUserDataUsageConsent`      | `adUserData`        |

Supply `eeaRegion` from your own region logic because Inth's policy model controls how you prompt, not where the user is located. Branch requires all three arguments.

## Before you start

Complete the [Swift](../frameworks/swift/quickstart.md), [Android](https://inth.com/docs/sdk/android/quickstart), or [React Native](https://inth.com/docs/sdk/react-native/quickstart) quickstart and add `marketing` and `analytics` to your Inth policy and native config. Install Branch using its [iOS](https://help.branch.io/developer-hub/ios-full-reference), [Android](https://help.branch.io/developer-hub/android-full-reference), or [React Native](https://help.branch.io/developer-hub/react-native-full-reference) guide. React Native requires `react-native-branch` 6.5 or later.

Connect the helper before Branch initializes its session so the first request carries the attribution level.

## Connect a Swift app

```swift title="BranchConsentOwner.swift"
import BranchSDK
import InthApple
import InthCore

final class BranchConsentOwner {
    private let integration: BranchIntegration

    init(core: ConsentCore, inEEA: Bool) {
        integration = BranchIntegration(
            core: core,
            setConsumerProtectionAttributionLevel: { level in
                let branchLevel: BranchAttributionLevel
                switch level {
                case .full: branchLevel = .full
                case .minimal: branchLevel = .minimal
                case .none: branchLevel = .none
                }
                Branch.getInstance().setConsumerProtectionAttributionLevel(branchLevel)
            },
            setDMAParamsForEEA: { consent in
                Branch.setDMAParamsForEEA(inEEA, adPersonalizationConsent: consent.adPersonalization, adUserDataUsageConsent: consent.adUserData)
            }
        )
    }

    func stop() { integration.cancel() }
    func syncAfterReset() { integration.sync() }
}
```

Inth names its type `BranchAttribution` so it does not collide with Branch's `BranchAttributionLevel`. On iOS, `setDMAParamsForEEA` is a class method on `Branch`, while `setConsumerProtectionAttributionLevel` runs on `Branch.getInstance()`.

## Automatic setup on Android

Inth can connect the Branch Android SDK 5 with configuration alone. Declare `branch` inside `<application>`:

```xml title="AndroidManifest.xml"
<meta-data
	android:name="com.inth.INTEGRATIONS"
	android:value="branch" />
```

If you install Inth in code instead of from the manifest, pass the same choice to `NativeConfig`:

```kotlin
InthAndroid.install(
	this,
	NativeConfig(
		projectUrl = "https://your-project.inth.app",
		automaticIntegrations = setOf(AutomaticIntegration.BRANCH),
	),
)
```

Call `Branch.getAutoInstance(this)` in `Application.onCreate` as Branch's guide says. Once `onCreate` has returned, before your first activity starts and Branch opens its session, Inth runs the same helper as [Connect an Android app](#connect-an-android-app) with `setConsumerProtectionAttributionLevel` and `setDMAParamsForEEA`. Inth supplies the EEA flag: `true` when an IAB TCF policy applies, or when the country Inth resolved for your policy is in the EEA (the 27 EU member states, Iceland, Liechtenstein and Norway) or is unknown; `false` for any other known country, including the United Kingdom and Switzerland. The manual helper can use the same rule through `GoogleDmaRegion.isEea(core)`. If Branch is not initialized by then, Inth logs a warning and leaves Branch alone.

Inth adds no Branch dependency. If the Branch SDK is not in the app, or its version is not supported, Inth logs one warning under the `inth` tag and starts without it. List several ids separated by commas, such as `firebaseAnalytics,appsFlyer`. The `inth-android` consumer R8 rules keep the Branch members Inth calls, so minified builds work. Use the automatic setup or the manual helper below, not both.

## Automatic setup on iOS

Inth can drive the Branch iOS SDK for you with no helper code. It calls `setConsumerProtectionAttributionLevel` on `Branch.getInstance()` and `Branch.setDMAParamsForEEA` with the same levels and order as the helper above. Branch must include both methods.

In a Swift app, add the id to your configuration before you install Inth:

```swift
var configuration = InthAppleConfiguration(projectURL: "https://your-project.inth.app")
configuration.automaticIntegrations = [.branch]
let core = try InthApple.install(configuration)
```

In bare React Native on iOS, list the id in the `com.inth.integrations` array in `Info.plist`, then rebuild the native app. In Expo, use the plugin's `integrations` option instead (see [Automatic setup in Expo](#automatic-setup-in-expo)); it writes this key for you:

```xml title="Info.plist"
<key>com.inth.integrations</key>
<array>
	<string>branch</string>
</array>
```

Inth looks for the Branch SDK in your app at runtime and does not link it. If the SDK is missing, or is a version Inth does not drive, Inth logs one warning and connects nothing. Inth keeps the connection for the life of the app, so do not also create the helper yourself. Other ids are `firebaseAnalytics`, `appsFlyer`, `adjust`, `branch`, and `singular`; unknown ids are logged and ignored.

Install Inth before Branch initializes its session, so the first request carries the attribution level.

Inth supplies the EEA flag for you. It is `true` when the IAB TCF policy applies (`IABTCF_gdprApplies` is `1`), `true` when the country the policy was resolved for is in the EEA (the 27 EU countries, Iceland, Liechtenstein, and Norway, but not the UK or Switzerland), `true` when the country is unknown, and `false` otherwise. When the flag changes, such as when the backend resolves the country after launch, Inth sends consent again. To use the same rule with the manual helper, call `GoogleDMARegion.isEEA(core:)`.

## Connect an Android app

```kotlin title="BranchConsent.kt"
import com.inth.android.integrations.BranchIntegration
import com.inth.core.Inth
import io.branch.referral.Branch
import io.branch.referral.Defines

fun connectBranchConsent(inEea: Boolean, onError: (Exception) -> Unit): BranchIntegration {
	val core = checkNotNull(Inth.current) { "Install Inth before connecting Branch" }
	return BranchIntegration(
		core = core,
		setConsumerProtectionAttributionLevel = { level ->
			Branch.getInstance().setConsumerProtectionAttributionLevel(
				Defines.BranchAttributionLevel.valueOf(level.name),
			)
		},
		setDMAParamsForEEA = { consent ->
			Branch.getInstance().setDMAParamsForEEA(inEea, consent.adPersonalization, consent.adUserData)
		},
		onError = onError,
	)
}
```

Call this after `Branch.getAutoInstance(this)` in `Application.onCreate` and retain the returned helper on the `Application`.

## Connect React Native or Expo

Copy the connection function into `branch-consent.ts`:

```ts title="branch-consent.ts"
import { connectBranch } from '@inth/react-native/integrations';
import type {
	BranchClient,
	ConsentIntegration,
} from '@inth/react-native/integrations';

export const connectAppBranch = (
	branch: BranchClient,
	onError: (error: unknown) => void
): ConsentIntegration => connectBranch(branch, { onError });
```

Wrap `react-native-branch` in `branch-vendor.ts`:

```ts title="branch-vendor.ts"
import branch from 'react-native-branch';

import { connectAppBranch } from './branch-consent';

export const connectBranchVendor = (
	inEea: boolean,
	onError: (error: unknown) => void
) =>
	connectAppBranch(
		{
			setConsumerProtectionAttributionLevel: (level) =>
				branch.setConsumerProtectionAttributionLevel(level),
			setDMAParamsForEEA: ({ adPersonalization, adUserData }) =>
				branch.setDMAParamsForEEA(inEea, adPersonalization, adUserData),
		},
		onError
	);
```

React Native uses the same level strings Branch accepts. Because JavaScript runs after Branch's native session starts, also set a default level in native code if the first session must carry it. Expo requires a custom native build with Branch's config plugin, not Expo Go.

## Automatic setup in Expo

Add `integrations` to Inth's config plugin:

```json title="app.json"
{
	"plugins": [
		[
			"@inth/react-native",
			{
				"projectUrl": "https://your-project.inth.app",
				"integrations": ["branch"]
			}
		]
	]
}
```

Prebuild writes `com.inth.INTEGRATIONS` to the Android manifest and the `com.inth.integrations` array to `Info.plist`. It refuses an unknown id, and removes both keys when you remove the option. On Android, the native SDK connects the vendor at launch, before JavaScript runs, so you do not need the JavaScript connection function above. Branch's Expo config plugin calls `getAutoInstance` in `MainApplication.onCreate`, so Branch is ready when Inth connects.

## Handle reset and teardown

Call `syncAfterReset()` on Swift, `sync()` on Android, or `await consent.sync()` on React Native to reapply the current level and DMA parameters. Calling `stop()`, `close()`, or `disconnect()` sets `NONE` and sends denied DMA values while deep links keep working.

When the level drops, Inth runs both calls even if one fails and reports the error to `onError`.

## Check the integration

1. Launch with no saved choice. Confirm Branch requests carry no advertising or device identifiers and a deep link still opens.
2. Grant `analytics` only. Confirm `MINIMAL`.
3. Grant `marketing`. Confirm `FULL` and DMA consent `true`.
4. Withdraw both. Confirm `NONE`.

Checked against `react-native-branch` `7.0.0`, `io.branch.sdk.android:library` `5.21.3`, and Branch iOS `3.14.2`. Complete mobile verification for [Swift](../frameworks/swift/verify.md), [Android](https://inth.com/docs/sdk/android/verify), or [React Native](https://inth.com/docs/sdk/react-native/verify) on real devices.
