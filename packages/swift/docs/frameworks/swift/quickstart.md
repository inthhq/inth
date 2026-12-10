---
title: Quickstart
description: Add native Inth consent screens to a SwiftUI iOS app, keep privacy
  settings reachable, and gate optional SDKs.
group: frameworks
---

Add a native consent prompt and Privacy settings entry to a SwiftUI app with one view modifier. Inth loads policy from your project, stores choices in Keychain, and opens native screens when a choice is owed. For UIKit apps, see [UIKit](./uikit.md).

## Set up with the CLI

Run `npx @inth/cli mobile setup` at your app root to generate starter consent files wired to your Inth project URL and privacy policy URL.

```sh
npx @inth/cli mobile setup --backend-url https://your-project.inth.app --privacy-policy-url https://your-app.example/privacy
```

**Add Inth consent to this Swift app**

Paste into Claude Code, Codex, Cursor, or another coding agent at the root of your iOS project.

```prompt
Add Inth consent management to this Swift iOS app.

1. Check that the target runs iOS 16.4 or newer in SwiftUI or UIKit. If the app uses React Native, Expo, or NitroUI, stop and tell me.
2. Add the SwiftPM package `https://github.com/inthhq/inth` (`from: "0.1.0"`) and link `InthCore`, `InthApple`, and `InthConsentUI`. Read `AGENTS.md` in the `inth` Swift package and follow the Swift quickstart (or UIKit guide for UIKit apps). Do not guess API names from memory.
3. Ask me for my Inth project URL (`https://your-project.inth.app`) and HTTPS privacy policy URL. Pass `projectURL` and `consentCategories` (`[.necessary, .analytics, .marketing]`) to `InthAppleConfiguration`. Never pass an in-code `policy` or `bundledPolicy`.
4. Attach `.inth(configuration, privacyPolicyURL:)` to the root view in SwiftUI (or wrap the root controller in `ConsentRootViewController` in UIKit) and add a standing Privacy settings button that calls `ConsentPrompt.current?.presentPreferences()`.
5. Disable auto-start on optional analytics and marketing SDKs, install Inth in `App.init` if SDKs boot early, and gate them on `decision(for: .analytics) == .granted` with a retained gate subscription.
6. Build and run on a signed simulator. Verify that no optional SDK fires before consent, Reject all persists across relaunch, and Privacy settings updates the gate.

Then list the files you changed, any SDK still outside consent, and how you verified the flow.
```

## Before you start

* iOS 16.4+ and Xcode with Swift 5.9+.
* An [Inth project](https://inth.com) with regional policies, `analytics` and `marketing` categories, and its HTTPS project URL (`https://your-project.inth.app`).
* Your app's HTTPS privacy policy URL.

## Add the Swift package

In Xcode, open **File > Add Package Dependencies...**, enter `https://github.com/inthhq/inth`, and select `0.1.0` or newer. Or add it to `Package.swift`:

```swift title="Package.swift"
dependencies: [
    .package(url: "https://github.com/inthhq/inth", from: "0.1.0"),
]
```

Link `InthCore` (state and gates), `InthApple` (Keychain, transport, lifecycle), and `InthConsentUI` (stock SwiftUI screens) to your app target. Keep simulator signing enabled so Keychain checks succeed.

## Add the consent prompt

Apply `.inth` to your SwiftUI root view and replace both placeholder URLs:

```swift title="MyApp.swift"
import InthApple
import InthConsentUI
import SwiftUI

@main
struct MyApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
                .inth(
                    InthAppleConfiguration(
                        projectURL: "https://your-project.inth.app",
                        consentCategories: [.necessary, .analytics, .marketing]
                    ),
                    privacyPolicyURL: URL(string: "https://example.com/privacy")!
                )
        }
    }
}
```

The modifier installs one shared engine, hydrates saved choices synchronously, and presents an owed prompt once policy resolves. Set `configuration.dryRun = true` inside `#if DEBUG` to drop outgoing records in development and CI (release builds refuse `dryRun` and unclaimed sandboxes; see [Troubleshooting](./troubleshooting.md)).

Pass `autoPresent: false` to call `ConsentPrompt.current?.presentPrompt()` yourself. With `NSUserTrackingUsageDescription` in `Info.plist`, the modifier requests ATT after consent closes if marketing was granted.

## Keep privacy settings reachable

Add a standing Privacy settings button in `ContentView.swift` or your app settings:

```swift title="ContentView.swift"
import InthConsentUI
import SwiftUI

struct ContentView: View {
    var body: some View {
        NavigationStack {
            Button("Privacy settings") {
                ConsentPrompt.current?.presentPreferences()
            }
            .navigationTitle("My app")
        }
    }
}
```

Under a US state opt-out policy, also add `PrivacyChoicesLink()` to your settings list; see [Offer an opt-out link](./headless.md#offer-an-opt-out-link).

## Gate optional SDKs

Disable vendor auto-start, install Inth in `App.init` with `try? InthApple.install(configuration)`, and start optional SDKs only when `decision(for: .analytics)` is `.granted`. Retain a gate subscription from [Build your own UI](./headless.md) so withdrawals stop collection.

## Check it works

Run under an opt-in policy:

1. Fresh launch: prompt opens; analytics stays off.
2. Tap **Reject all** and relaunch: prompt stays closed; analytics stays off.
3. Open **Privacy settings**, enable analytics, and save: settings show it enabled.
4. Disable analytics, save, and relaunch: it stays off.

Local saves queue backend delivery; complete [Verify mobile consent](./verify.md) before release.

## Next steps

* [Connect mobile SDKs](../../integrations/overview.md#mobile-sdks): wire Firebase Analytics and PostHog.
* [UIKit](./uikit.md): host native screens in UIKit.
* [Customize](./customize.md): theme colors, branding, layout, and copy.
* [Build your own UI](./headless.md): build custom screens, opt-out links, and SDK subscriptions.
* [Mobile IAB and ads](./iab.md): configure TCF, Additional Consent, and ATT.
* [Mobile offline consent](./offline.md): cached policy and queued delivery without network.
