# Inth for Swift

Native iOS consent management for SwiftUI and UIKit apps (iOS 16.4+). Inth
resolves your Inth project's policy, stores choices on the device, presents
consent screens, handles IAB TCF 2.4, Google Additional Consent v2, and GPP,
and provides synchronous gates for optional SDKs. It also powers the iOS side of
`@inth/react-native`.

Start with the [Swift quickstart](../sdk/docs/frameworks/swift/quickstart.mdx).
It names the files to add to your app, shows the stock consent presenter and
keeps a Privacy settings action available after the first choice.

## Products

The root `Package.swift` names the package `inth` and exports these products:

| Product | Purpose |
| --- | --- |
| `InthCore` | Policy evaluation, consent and IAB authority, durable records, queued saves and cached gates |
| `InthApple` | Protected Keychain installation, HTTP transport, lifecycle/reachability handling and optional ATT orchestration |
| `InthConsentUI` | Optional SwiftUI prompt, settings, native drafts and disclosure screens |

SwiftUI and UIKit consent UI requires iOS 16.4 or later. The core and platform
products do not depend on React Native, Expo or a JavaScript runtime. Apps with
their own UI can omit `InthConsentUI`.

Add `https://github.com/inthhq/inth-swift` (`from: "0.1.0"`) with Swift Package
Manager in Xcode or `Package.swift`. See
[mobile availability](../sdk/docs/frameworks/swift/availability.mdx) for
package coordinates and release scope.

## Guides and examples

- [SwiftUI quickstart](../sdk/docs/frameworks/swift/quickstart.mdx)
- [UIKit integration](../sdk/docs/frameworks/swift/uikit.mdx)
- [Native gates and custom UI](../sdk/docs/frameworks/swift/headless.mdx)
- [Colors, identity and copy](../sdk/docs/frameworks/swift/customize.mdx)
- [IAB and advertising](../sdk/docs/frameworks/swift/iab.mdx)
- [Offline startup and persistence](../sdk/docs/frameworks/swift/offline.mdx)
- [App verification](../sdk/docs/frameworks/swift/verify.mdx)

`Examples/AppleInstallation/Quickstart` contains the quickstart's checked source
files. Select either the SwiftUI or UIKit entry point, not both. The
[runnable SwiftUI example](Examples/swiftui-consent/README.md) also has a custom
category form, unavailable-policy mode and delivery status. The
[custom consent example](Examples/custom-consent/README.md) draws its own
prompt, preferences and IAB TCF screens on the headless blocks. The maintained
[native consent demo](../../examples/native/consent-demo/README.md) includes SwiftUI,
UIKit and IAB review modes.

## Headless blocks

`InthConsentUI` also has blocks that carry behaviour and no look, for an app
that draws its own consent screens. Inth supplies the state, the actions, the
localized copy and the accessibility. The stock screens run on the same draft.

| Block | What it does |
| --- | --- |
| `ConsentDraft` | Staged category and IAB choices, a save that names the revision it was read at, stale and retry handling, and the copy |
| `ConsentDraft.iab` | The IAB TCF selection with the commands `useIAB()` has on the web, and the disclosure as rows |
| `HeadlessConsentPrompt` | Shows your first layer only while the policy owes one |
| `HeadlessConsentPreferences` | Your preferences screen, with close-after-save and a check before unsaved edits are dropped |
| `ConsentGate`, `ConsentReady` | Show content only while the saved decision allows it, or once a policy is resolved |
| `ConsentActions` | Equal-width actions that stack when a label does not fit or text is large |
| `consentPane(_:)`, `consentInitialFocus()` | VoiceOver hears the screen change and starts on your heading |

```swift
@StateObject private var draft = ConsentDraft(core: core)

HeadlessConsentPrompt(draft: draft, onOpenPreferences: { showPreferences = true }) { prompt in
    VStack {
        Text(prompt.title)
        Text(prompt.description)
        ConsentActions {
            Button(prompt.rejectAllLabel) { prompt.rejectAll() }
            Button(prompt.acceptAllLabel) { prompt.acceptAll() }
        }
        Button(prompt.customizeLabel) { prompt.openPreferences() }
    }
    .consentPane(prompt.title)
}
```

A save reports `true` once the choice is stored on the device. A
`concurrent-change` refusal turns the draft stale and keeps the edits until
`reset()`. A storage failure keeps the edits and sets `errorMessage`. Gate SDKs
on the saved decision, never on a draft.

## Consent before optional SDK startup

Call `InthApple.install` before starting optional SDKs. It verifies protected
storage and hydrates the process's single core before returning. A fresh
installation remains pending until a usable policy is available.

The mobile SDKs work with the Inth hosted service. The configuration takes one
`projectURL`, the project URL from your Inth dashboard, such as
`https://your-project.inth.app`. Any other host is refused at install with an
error that says what to write. There is no self-hosted mode, custom transport,
or embedded policy. The SDK caches the last fetched policy on the device for
subsequent offline launches.

Each consent record names a `property`. It is the app's bundle identifier,
lowercased, unless you set `property:` on `InthAppleConfiguration`.
`identify(_:identityToken:)` keeps the external ID on the device and on later
records. It links the person on the backend only when you pass an identity
token, and it never stores the token.

`dryRun: true` is for development and CI. The prompt, storage, gates and
consent signals work as normal, and consent records are dropped instead of
queued or sent. A release build refuses to install with it, so pass it only
inside `#if DEBUG`. In a debug build it also lets `projectURL` be any `https`
URL or `http` on `localhost`.

`isAllowed`, `decision(for:)`, `snapshot` and `isReady` read cached native
state. They do not fetch a policy or wait for storage. Keep a `gate`
subscription for integrations that must stop after withdrawal, and cancel its
handle when the owner goes away. Snapshot and gate callbacks can arrive on any
queue; UI updates belong on the main actor.

Category writes use native `CommitIntent` values. Save with an expected
snapshot revision when editing a draft, and keep refused drafts available for
retry. Local `.committed` success is separate from backend delivery.

## IAB and platform signals

The core owns native IAB drafts, revision-bound commits, TC Strings, vendor and
purpose choices, legitimate-interest objections, publisher restrictions and
Google Additional Consent v2. A committed IAB decision is stored with its
policy and disclosure authority and included in consent-save payloads.

`iabPresentation()` returns retained disclosures with a detached draft and
editing status. New grants require current valid authority; an expired list can
remain readable for partner details. Use native vendor/purpose/provider gates
before advertising work. A category Boolean or a served vendor list is not a
complete IAB decision.

The Apple installer projects vendor-readable `IABTCF_*` values to standard
UserDefaults while the protected native record remains authoritative. Pass
`iab:` to `InthAppleConfiguration` to turn IAB TCF on. IAB registration,
mobile validation and Google App certification remain separate requirements.

## Build and test

From the repository root:

```sh
swift build
swift test
```

The nested package also exposes the benchmark executable:

```sh
swift run --package-path packages/swift InthCoreBench
```

The shared fixtures in `packages/native-protocol` check wire behavior across Swift,
Kotlin and TypeScript. Package tests do not replace the iOS app journeys in the
verification guide.

`Sources/InthCore/Resources/PrivacyInfo.xcprivacy` ships as a SwiftPM resource.
Review the app's final privacy manifest along with the other SDKs it embeds.
