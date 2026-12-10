---
name: inth-swift
description: Set up, theme, or debug native Inth consent in SwiftUI and UIKit apps with the InthCore, InthApple, and InthConsentUI SwiftPM products.
---

# Inth for Swift

The Markdown under `./docs` matches the installed Swift package version. Read it before writing code instead of guessing APIs from memory.

## Start here

- [SwiftUI quickstart](./docs/frameworks/swift/quickstart.md)
- [UIKit setup](./docs/frameworks/swift/uikit.md)
- [Availability and SwiftPM products](./docs/frameworks/swift/availability.md)
- [Theme native SwiftUI screens](./docs/frameworks/swift/customize.md)
- [Headless UI and native SDK gates](./docs/frameworks/swift/headless.md)
- [IAB TCF, Additional Consent, and ATT](./docs/frameworks/swift/iab.md)
- [IAB GPP strings](./docs/frameworks/swift/gpp.md)
- [Offline consent and queued delivery](./docs/frameworks/swift/offline.md)
- [Identity sync and reset](./docs/frameworks/swift/identity.md)
- [Consent in WebViews](./docs/frameworks/swift/webview.md)
- [Verify the integration](./docs/frameworks/swift/verify.md)
- [Troubleshooting](./docs/frameworks/swift/troubleshooting.md)
- [Mobile vendor integrations](./docs/integrations/overview.md)

## Rules

- Install with Swift Package Manager (`https://github.com/inthhq/inth-swift`, products `InthCore`, `InthApple`, and `InthConsentUI`). Link `InthCore`, `InthApple`, and optionally `InthConsentUI` (iOS 16.4+ for SwiftUI and UIKit consent UI).
- Install one engine, once, at launch, with `InthApple.install(InthAppleConfiguration(projectURL: ...))`, and keep the returned core. `Inth.current` returns it later. Never install a second engine.
- `projectURL` is the project URL from the Inth dashboard, such as `https://your-project.inth.app`. Mobile works only with Inth hosted projects: no self-hosted backend, no offline-only mode, no custom transport, and no `initURL`.
- Pass `dryRun: true` only inside `#if DEBUG` for development and CI. Release builds refuse it.
- `snapshot()`, `isAllowed(_:)`, `decision(for:)`, and `isReady()` read cached state and never block, so SDK startup code may call them on the main thread.
- Disable vendor automatic initialization, start an optional SDK only on `.granted`, and keep a `gate` subscription so a withdrawal stops it. `.pending` is not a refusal.
- Keep a Privacy settings action reachable after the first prompt closes.
- A successful save means the choice is stored on the device and queued for delivery (under `dryRun`, nothing is queued), not proof of backend delivery.
- App Tracking Transparency (ATT) and consent are separate. Neither grants the other.

./docs/README.md lists every bundled page.
