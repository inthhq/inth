---
title: Availability
description: Add the SwiftPM package for iOS, see which mobile SDK fits your
  app, and check what the 0.1.0 release supports.
group: frameworks
---

Inth ships native Swift and Kotlin SDKs, a React Native adapter with an Expo config plugin, and a NitroUI adapter. Version `0.1.0` is available publicly on npm, Maven Central, and Swift Package Manager.

## Choose your app

| App type | Start here                          | What you add                                               |
| -------- | ----------------------------------- | ---------------------------------------------------------- |
| SwiftUI  | [Swift quickstart](./quickstart.md) | SwiftPM core, Apple services, and optional SwiftUI screens |
| UIKit    | [UIKit setup](./uikit.md)           | The same Swift products with a UIKit host                  |

Swift apps can use the core and platform services without the stock UI. Kotlin apps use the Android SDK, React Native and Expo apps use `@inth/react-native`, and NitroUI apps use `@inth/nitro-ui`; each has its own section of these docs.

## Install the Swift package

Add `https://github.com/inthhq/inth-swift` (`from: "0.1.0"`) with Swift Package Manager in Xcode or `Package.swift`. The package exports `InthCore`, `InthApple`, and `InthConsentUI`.

Every Inth mobile SDK connects exclusively to Inth hosted projects. It takes your project URL from the Inth dashboard, such as `https://your-project.inth.app`, and refuses any other host.

Verify the SwiftPM repository URL is `https://github.com/inthhq/inth-swift`.

## Release scope

Version `0.1.0` includes native category consent, notice acknowledgement, IAB TCF choices, Google Additional Consent v2, protected platform storage, SDK gates, the last fetched policy for launches without network, queued delivery on reconnect, and a `dryRun` switch for development and CI.

The stock consent screens are SwiftUI presenters. To set up IAB TCF, read [IAB and ads](./iab.md).

## Certification and production rollout

Inth's CMP ID is 490. IAB Europe lists it for web and native mobile apps, and the Inth SDKs write it into every TC String. Google certification is a separate review by Google and is not established by a working demo.

Complete the [mobile verification checklist](./verify.md) with your actual app, Inth project, vendor SDKs, and release binaries before rolling out to production.
