---
title: Datadog RUM
description: Sync Datadog RUM TrackingConsent with Inth three-state consent
  decisions in Swift, Kotlin, React Native, and Expo.
seoTitle: Datadog RUM mobile consent with Inth
seoDescription: Map Inth granted, denied, and pending decisions 1:1 to Datadog
  TrackingConsent in Swift, Android, React Native, and Expo.
group: integrations
---

The bundled Datadog helper in `InthApple`, `inth-android`, `@inth/react-native/integrations`, and `@inth/nitro-ui/integrations` maps Inth's three-state `ConsentDecision` 1:1 to Datadog's `TrackingConsent`. It defaults to `analytics` and adds no Datadog dependency. There is no web helper.

## What the helper changes

| Inth decision                             | Datadog `TrackingConsent` | Behavior                                                       |
| ----------------------------------------- | ------------------------- | -------------------------------------------------------------- |
| `pending`                                 | `pending`                 | Buffers events until a policy resolves and the visitor chooses |
| `granted`                                 | `granted`                 | Uploads buffered and new events                                |
| `denied`                                  | `notGranted`              | Drops buffered events and stops collection                     |
| Helper cancelled, closed, or disconnected | `notGranted`              | Stops collection and unsubscribes                              |

Initialize Datadog with `TrackingConsent.pending` (or `notGranted` if you do not want in-memory buffering before a decision), then connect the helper right after installing Inth.

## Before you start

Complete the [Swift](../frameworks/swift/quickstart.md), [Android](https://inth.com/docs/sdk/android/quickstart), or [React Native](https://inth.com/docs/sdk/react-native/quickstart) quickstart and include `analytics` in your Inth policy and native configuration. Install the Datadog iOS, Android, or `@datadog/mobile-react-native` SDK separately.

## Connect a Swift app

```swift title="DatadogConsentOwner.swift"
import DatadogCore
import InthApple
import InthCore

final class DatadogConsentOwner {
    private let integration: DatadogIntegration

    init(core: ConsentCore) {
        integration = DatadogIntegration(core: core) { consent in
            let ddConsent: TrackingConsent = switch consent {
            case .granted: .granted
            case .notGranted: .notGranted
            case .pending: .pending
            }
            Datadog.set(trackingConsent: ddConsent)
        }
    }

    func stop() { integration.cancel() }
    func syncAfterReset() { integration.sync() }
}
```

## Connect an Android app

```kotlin title="DatadogConsent.kt"
import com.datadog.android.Datadog
import com.datadog.android.privacy.TrackingConsent
import com.inth.android.integrations.DatadogIntegration
import com.inth.android.integrations.DatadogTrackingConsent
import com.inth.core.Inth

fun connectDatadogConsent(onError: (Exception) -> Unit): DatadogIntegration {
	val core = checkNotNull(Inth.current) { "Install Inth before connecting Datadog" }
	return DatadogIntegration(
		core = core,
		setTrackingConsent = { consent ->
			val ddConsent = when (consent) {
				DatadogTrackingConsent.GRANTED -> TrackingConsent.GRANTED
				DatadogTrackingConsent.NOT_GRANTED -> TrackingConsent.NOT_GRANTED
				DatadogTrackingConsent.PENDING -> TrackingConsent.PENDING
			}
			Datadog.setTrackingConsent(ddConsent)
		},
		onError = onError,
	)
}
```

Retain the returned helper on your `Application`.

## Connect React Native or Expo

Copy the connection function into `datadog-consent.ts`:

```ts title="datadog-consent.ts"
import { connectDatadog } from '@inth/react-native/integrations';
import type {
	ConsentIntegration,
	DatadogClient,
} from '@inth/react-native/integrations';

export const connectAppDatadog = (
	datadog: DatadogClient,
	onError: (error: unknown) => void
): ConsentIntegration => connectDatadog(datadog, { onError });
```

Wrap `@datadog/mobile-react-native` in `datadog-vendor.ts`:

```ts title="datadog-vendor.ts"
import {
	DdSdkReactNative,
	TrackingConsent,
} from '@datadog/mobile-react-native';

import { connectAppDatadog } from './datadog-consent';

const consentMap = {
	granted: TrackingConsent.GRANTED,
	notGranted: TrackingConsent.NOT_GRANTED,
	pending: TrackingConsent.PENDING,
} as const;

export const connectDatadogVendor = (onError: (error: unknown) => void) =>
	connectAppDatadog(
		{
			setTrackingConsent: (consent) =>
				DdSdkReactNative.setTrackingConsent(consentMap[consent]),
		},
		onError
	);
```

Expo requires a development build with the Datadog config plugin, not Expo Go.

## Handle reset and teardown

Call `syncAfterReset()` on Swift, `sync()` on Android, or `await consent.sync()` on React Native if your app reinitializes Datadog. Calling `stop()`, `close()`, or `await consent.disconnect()` sets `notGranted` and detaches the helper.

## Verify Datadog RUM

1. Launch with no saved choice while offline or before policy init settles. Confirm Datadog stays in `pending` and uploads nothing.
2. Reject `analytics`. Confirm Datadog switches to `notGranted` and drops buffered events.
3. Grant `analytics`. Confirm Datadog switches to `granted` and uploads RUM sessions.
4. Withdraw `analytics`. Confirm Datadog switches back to `notGranted`.
5. Toggle `marketing` only. Confirm `setTrackingConsent` is not called again.

Complete mobile verification for [Swift](../frameworks/swift/verify.md), [Android](https://inth.com/docs/sdk/android/verify), or [React Native](https://inth.com/docs/sdk/react-native/verify) on real devices.
