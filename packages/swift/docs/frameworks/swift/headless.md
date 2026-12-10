---
title: Build your own UI
description: Build custom SwiftUI consent prompts, preferences, and IAB screens
  with headless blocks and native SDK gates.
group: frameworks
---

Build custom SwiftUI consent screens using the unstyled headless blocks in `InthConsentUI`. They track whether a prompt is owed, hold drafts, save choices, supply translated copy, and wire VoiceOver while leaving layout, typography, color, and motion to your app.

Link `InthCore`, `InthApple`, and `InthConsentUI`. Call `InthApple.install(_:)` during launch with the same `InthAppleConfiguration` used in the [Swift quickstart](./quickstart.md), and omit `.inth`. Your app owns the layout, privacy policy link, and standing Privacy settings entry.

## Gate content on a permission

`ConsentGate` renders its content only while the committed decision allows it. An unresolved policy evaluates as not allowed:

```swift
ConsentGate(.marketing) { AdBanner() } fallback: { AdPlaceholder() }
ConsentGate(vendorId: 755, purposeId: 1) { GoogleAds() }
ConsentGate(allowed: { $0.isCustomVendorAllowed("internal-ads") }) { HouseAds() }
```

Use the first form for a category, the second for an IAB vendor and purpose (with optional `basis:` for legitimate interest), and the third for any predicate on the core (such as a single purpose, custom partner, or Additional Consent provider). `ConsentReady` renders once a policy has resolved.

## Show your own first prompt

Create one `ConsentDraft` in a `@StateObject` so unsaved edits survive view updates, and pass it to both blocks. `HeadlessConsentPrompt` renders its content only while the resolved policy owes a prompt:

```swift title="Sources/ledger-consent.swift"
struct LedgerConsent: View {
    @StateObject private var draft: ConsentDraft
    @ObservedObject private var state: LedgerConsentState
    private let privacyPolicyURL: URL
    @Environment(\.colorScheme) private var colorScheme

    init(core: ConsentCore, privacyPolicyURL: URL, state: LedgerConsentState) {
        // One draft for both screens, kept for as long as this view is.
        _draft = StateObject(wrappedValue: ConsentDraft(core: core))
        self.state = state
        self.privacyPolicyURL = privacyPolicyURL
    }

    var body: some View {
        ZStack {
            // The block decides when a prompt is owed. The sheet below is the app's own.
            HeadlessConsentPrompt(draft: draft, onOpenPreferences: { state.preferencesOpen = true }) { prompt in
                if !state.preferencesOpen {
                    // The partner count in the IAB text opens the partner list itself, not the first tab.
                    PromptSheet(prompt: prompt, draft: draft, policyURL: privacyPolicyURL, openPartners: {
                        state.tab = 2
                        prompt.openPreferences()
                    })
                }
            }
            if state.preferencesOpen {
                HeadlessConsentPreferences(draft: draft, onClose: { state.preferencesOpen = false }) { preferences in
                    PreferencesPage(preferences: preferences, draft: draft, tab: $state.tab, policyURL: privacyPolicyURL)
                }
            }
        }
        .environment(\.ledger, Ledger(dark: colorScheme == .dark))
    }
}
```

`ConsentPromptScope` provides the copy and actions to wire:

| Member                                                                                         | Purpose                                                                                                                        |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `isNotice`                                                                                     | `true` for a notice to acknowledge, `false` for a consent choice.                                                              |
| `title`, `description`, `detail`, `reason`                                                     | Localized copy in the policy language (`reason` explains re-prompts).                                                          |
| `iab`                                                                                          | Required IAB first-layer copy under a TCF policy.                                                                              |
| `acceptAll()`, `rejectAll()`, `acknowledge()`                                                  | One-tap saves that dismiss the prompt after storage succeeds.                                                                  |
| `openPreferences()`                                                                            | Calls your `onOpenPreferences` handler.                                                                                        |
| `isStale`, `reload()`                                                                          | Set when another surface saved after this prompt loaded. Show `iabCopy.appSettingsChanged` and wire `reload()`.                |
| `listUnavailable`, `listOutdated`, `refresh()`                                                 | Set when the IAB vendor list is stale or offline. Show `listOutdated`, keep Reject all, hide Accept all, and wire `refresh()`. |
| `acceptAllLabel`, `rejectAllLabel`, `customizeLabel`, `acknowledgeLabel`, `privacyPolicyLabel` | Localized button and link labels.                                                                                              |

## Build a preferences screen with a draft

`HeadlessConsentPreferences` wraps your preferences screen and exposes `categories` with titles, descriptions, lock state, and switch bindings:

```swift title="Sources/ledger-consent.swift"
private struct PreferencesPage: View {
    @ObservedObject var preferences: ConsentPreferencesScope
    @ObservedObject var draft: ConsentDraft
    @Binding var tab: Int
    let policyURL: URL
    @Environment(\.ledger) private var l

    var body: some View {
        let copy = draft.iabCopy
        let iab = preferences.iab
        VStack(spacing: 0) {
            HStack(alignment: .firstTextBaseline) {
                Text(preferences.title).font(l.heading).foregroundColor(l.ink)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityAddTraits(.isHeader).consentInitialFocus()
                // Close goes through the scope, so unsaved edits ask first.
                TextAction(text: copy.appClose, isEnabled: !draft.isSaving, id: "ledger.preferences.close", action: { preferences.requestClose() })
            }
            .padding(.horizontal, 28).padding(.top, 18).padding(.bottom, 8)
            if iab != nil {
                LedgerTabs(titles: [copy.appThisApp, copy.preferenceCenterVendorListPurposes, copy.appPartners], selected: $tab)
                    .padding(.horizontal, 28)
            }
            LedgerRule(strong: true)
            ScrollView {
                VStack(alignment: .leading, spacing: 4) {
                    if draft.isStale {
                        LedgerNotice(title: copy.appSettingsChanged, detail: copy.appSettingsChangedDetail, action: copy.appLoadCurrentSettings) { draft.reset() }
                    }
                    if draft.listUnavailable {
                        LedgerNotice(title: copy.appListOutdated, action: copy.appTryAgain) { draft.refresh() }
                    }
                    if let iab, tab == 1 {
                        IABPurposes(iab: iab)
                    } else if let iab, tab == 2 {
                        IABPartners(iab: iab)
                    } else {
                        Text(preferences.description).font(l.body).foregroundColor(l.ink).padding(.bottom, 12)
                        // Each row carries its copy, its lock and the setter for its switch.
                        ForEach(Array(preferences.categories.enumerated()), id: \.element.id) { index, row in
                            LedgerRow(index: String(format: "%02d", index + 1), title: row.title, description: row.description, note: row.note,
                                state: row.lockedLabel, isOn: row.locked ? nil : row.isOn, isEnabled: row.isEnabled,
                                id: "ledger.category.\(row.category.rawValue)", onChange: { row.set($0) })
                        }
                        if let changed = preferences.lastChanged {
                            Text(changed).font(l.small).foregroundColor(l.faint).padding(.top, 16)
                        }
                        LedgerLink(text: copy.preferenceCenterVendorListPrivacyPolicy, url: policyURL)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 28).padding(.vertical, 20)
            }
            LedgerRule(strong: true)
            VStack(alignment: .leading, spacing: 12) {
                if preferences.confirmDiscard {
                    Text(copy.appDiscardChangesTitle).font(l.row).foregroundColor(l.ink)
                    Text(copy.appDiscardChangesDetail).font(l.small).foregroundColor(l.faint)
                    ConsentActions {
                        Stamp(text: copy.appKeepEditing, draft: draft, filled: false, id: "ledger.discard.keep", onTap: { preferences.keepEditing() })
                        Stamp(text: copy.appDiscardChanges, draft: draft, id: "ledger.discard.confirm", onTap: { preferences.discard() })
                    }
                } else {
                    Failure(draft: draft, retry: { preferences.retry() })
                    ConsentActions {
                        Stamp(text: preferences.rejectAllLabel, draft: draft, action: .rejectAll, filled: false, id: "ledger.preferences.reject", onTap: { preferences.rejectAll() })
                        Stamp(text: preferences.acceptAllLabel, draft: draft, action: .acceptAll, filled: false, id: "ledger.preferences.accept", onTap: { preferences.acceptAll() })
                    }
                    Stamp(text: preferences.saveLabel, draft: draft, action: .save, accent: true, id: "ledger.preferences.save", onTap: { preferences.save() })
                }
            }
            .padding(.horizontal, 28).padding(.vertical, 16)
        }
        .background(l.paper.ignoresSafeArea())
        .consentPane(preferences.title)
        .accessibilityAddTraits(.isModal)
        .accessibilityIdentifier("ledger.preferences")
    }
}
```

Hide the switch when `locked` is `true` and render `lockedLabel` ("Always on" for `necessary`, or "Off" plus `note` when GPC or a strict policy restricts the category). `isEnabled` becomes `false` while saving, while stale, or while an IAB list is uneditable.

Edits stay in the draft until `save()`. The draft seeds from recorded choices (not effective permissions) and tracks updates while clean. Handle each save state:

| State                   | Meaning                                         | UI action                                                                                                       |
| ----------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `draft.isSaving`        | A save is in progress.                          | Disable controls and dismissal. `savingAction` names the active button; `showProgress` turns true after 400 ms. |
| `draft.errorMessage`    | Storage refused the write; edits remain intact. | Display the error and wire `retry()` (omit retry when `listUnavailable` is true; use `refresh()` instead).      |
| `draft.isStale`         | Another surface saved after this draft opened.  | Show `iabCopy.appSettingsChanged` and wire `draft.reset()`.                                                     |
| `draft.listUnavailable` | The IAB vendor list is stale or offline.        | Show `iabCopy.appListOutdated` and wire `draft.refresh()`.                                                      |
| `confirmDiscard`        | The user tried to dismiss with unsaved edits.   | Show a confirmation wired to `discard()` and `keepEditing()`.                                                   |

Each save passes the snapshot revision the draft read. The core rejects stale writes with `concurrent-change` and retains your edits so the user can review against updated settings. A successful save confirms durable device storage and queues backend delivery; `save(_:)` also offers an `async` overload returning whether storage succeeded.

## Build your own IAB screen

Under a TCF policy, `iab` on the scope (or `draft.iab`) exposes an `IABDraftHandle` with disclosure rows and draft commands:

```swift title="Sources/ledger-consent.swift"
private struct IABPurposes: View {
    let iab: IABDraftHandle
    @Environment(\.ledger) private var l

    var body: some View {
        let copy = iab.draft.iabCopy
        ForEach(iab.purposes) { purpose in
            Expandable { toggle in
                LedgerRow(index: String(format: "%02d", purpose.id), title: purpose.name, description: purpose.description, note: purpose.partnersNote,
                    isOn: purpose.consent, isEnabled: purpose.isEnabled, id: "ledger.purpose.\(purpose.id).consent", onChange: { purpose.setConsent($0) })
                TextAction(text: "+", id: "ledger.purpose.\(purpose.id).more", action: toggle).padding(.leading, 40)
            } detail: {
                DefinitionText(definition: purpose.definition)
                // Turning the legitimate-interest switch off is the objection.
                if let interest = purpose.legitimateInterest {
                    if let explanation = iab.legitimateInterestExplanation { Text(explanation).font(l.small).foregroundColor(l.faint) }
                    LedgerRow(index: "LI", title: copy.preferenceCenterPurposeItemLegitimateInterest, description: purpose.rightToObject,
                        isOn: interest, isEnabled: purpose.isEnabled, id: "ledger.purpose.\(purpose.id).li", onChange: { purpose.setLegitimateInterest($0) })
                }
            }
        }
        if !iab.specialFeatures.isEmpty { LedgerSection(title: copy.preferenceCenterVendorListSpecialFeatures) }
        ForEach(iab.specialFeatures) { feature in
            LedgerRow(index: "SF", title: feature.name, description: feature.description, note: copy.appSpecialFeatureOptIn,
                isOn: feature.optIn, isEnabled: feature.isEnabled, id: "ledger.special-feature.\(feature.id)", onChange: { feature.setOptIn($0) })
            DefinitionText(definition: feature.definition)
        }
        // Special purposes and features take no choice: their standard text and no switch.
        if !iab.specialPurposes.isEmpty { LedgerSection(title: copy.preferenceCenterVendorListSpecialPurposes) }
        ForEach(iab.specialPurposes) { item in
            LedgerRow(index: "SP", title: item.name, description: item.description, state: copy.appNoChoice, id: "ledger.special-purpose.\(item.id)")
            DefinitionText(definition: item)
        }
        if let explanation = iab.specialPurposesExplanation, !iab.specialPurposes.isEmpty {
            Text(explanation).font(l.small).foregroundColor(l.faint)
        }
        if !iab.features.isEmpty { LedgerSection(title: copy.preferenceCenterFeaturesTitle) }
        ForEach(iab.features) { item in
            LedgerRow(index: "F", title: item.name, description: item.description, state: copy.appNoChoice, id: "ledger.feature.\(item.id)")
            DefinitionText(definition: item)
        }
        if !iab.features.isEmpty { Text(iab.featuresExplanation).font(l.small).foregroundColor(l.faint) }
        if let storage = iab.consentStorage { Text(storage).font(l.small).foregroundColor(l.faint).padding(.top, 16) }
    }
}

private struct IABPartners: View {
    let iab: IABDraftHandle
    @Environment(\.ledger) private var l

    var body: some View {
        ForEach(iab.vendors) { vendor in
            Partner(id: "ledger.vendor.\(vendor.id)", name: vendor.name, summary: vendor.summary, status: vendor.statusLabel,
                consent: vendor.consent, interest: vendor.legitimateInterest, isEnabled: vendor.isEnabled,
                setConsent: { vendor.setConsent($0) }, setInterest: { vendor.setLegitimateInterest($0) }, iab: iab,
                page: { PartnerPage(vendor.details, iab: iab) })
        }
        // Providers and custom partners are not IAB vendors, so each gets its own section and notice.
        if !iab.adTechProviders.isEmpty {
            LedgerSection(title: iab.adTechProvidersHeading)
            Text(iab.adTechProvidersNotice).font(l.small).foregroundColor(l.faint)
        }
        ForEach(iab.adTechProviders) { provider in
            LedgerRow(index: "AC", title: provider.name, isOn: provider.consent, isEnabled: provider.isEnabled,
                id: "ledger.provider.\(provider.id)", onChange: { provider.setConsent($0) })
            LedgerLink(text: iab.draft.iabCopy.preferenceCenterVendorListPrivacyPolicy, url: provider.policyURL)
        }
        if !iab.customVendors.isEmpty {
            LedgerSection(title: iab.customVendorsHeading)
            Text(iab.customVendorsNotice).font(l.small).foregroundColor(l.faint)
        }
        ForEach(iab.customVendors) { vendor in
            Partner(id: "ledger.custom-vendor.\(vendor.id)", name: vendor.name, summary: vendor.summary, status: vendor.statusLabel,
                consent: vendor.consent, interest: vendor.legitimateInterest, isEnabled: vendor.isEnabled,
                setConsent: { vendor.setConsent($0) }, setInterest: { vendor.setLegitimateInterest($0) }, iab: iab,
                page: { PartnerPage(vendor.details, iab: iab) })
        }
    }
}

/// One partner: a line in the ledger that opens in place to its switches and everything it discloses.
private struct Partner: View {
    let id: String
    let name: String
    let summary: String
    let status: String
    let consent: Bool?
    let interest: Bool?
    let isEnabled: Bool
    let setConsent: (Bool) -> Void
    let setInterest: (Bool) -> Void
    let iab: IABDraftHandle
    let page: () -> PartnerPage
    @Environment(\.ledger) private var l

    var body: some View {
        let copy = iab.draft.iabCopy
        Expandable { toggle in
            LedgerRow(index: "→", title: name, description: summary, state: status, id: id + ".row", more: toggle)
        } detail: {
            // Built only when the line is open.
            let page = self.page()
            if let note = page.note { Text(note).font(l.small.italic()).foregroundColor(l.faint) }
            LedgerLink(text: copy.preferenceCenterVendorListPrivacyPolicy, url: page.privacyPolicy)
            LedgerLink(text: copy.appLegitimateInterestStatement, url: page.legitimateInterestClaim)
            if let consent {
                LedgerRow(index: "C", title: copy.appConsent, description: page.consentPurposes.joined(separator: ", "),
                    isOn: consent, isEnabled: isEnabled, id: id + ".consent", onChange: setConsent)
            }
            if let interest {
                LedgerRow(index: "LI", title: copy.preferenceCenterPurposeItemLegitimateInterest, description: page.legitimateInterestPurposes.joined(separator: ", "),
                    note: copy.appTurnOffToObject, isOn: interest, isEnabled: isEnabled, id: id + ".li", onChange: setInterest)
                if let explanation = iab.legitimateInterestExplanation { Text(explanation).font(l.small).foregroundColor(l.faint) }
            }
            if !page.notAllowedPurposes.isEmpty {
                Text(copy.format(copy.appNotAllowedPurposes, ["purposes": page.notAllowedPurposes.joined(separator: ", ")]))
                    .font(l.small).foregroundColor(l.faint)
            }
            Group {
                Facts(title: copy.preferenceCenterVendorListSpecialPurposes, facts: PartnerPage.facts(page.specialPurposes, value: copy.appNoChoice))
                // Wherever features appear they carry their standard text and illustrations, and no switch.
                if !page.features.isEmpty { LedgerLabel(text: copy.preferenceCenterFeaturesTitle).padding(.top, 10) }
                ForEach(page.features) { feature in
                    LedgerRow(index: "F", title: feature.name, description: feature.description, state: copy.appNoChoice, id: id + ".feature.\(feature.id)")
                    ForEach(feature.illustrations, id: \.self) { Text("\u{2014} " + $0).font(l.small).foregroundColor(l.faint) }
                }
                if !page.features.isEmpty { Text(iab.featuresExplanation).font(l.small).foregroundColor(l.faint) }
                Facts(title: copy.preferenceCenterVendorListSpecialFeatures, facts: page.specialFeatures)
                Facts(title: copy.appDataCollected, facts: PartnerPage.facts(page.dataCategories, value: nil))
                Facts(title: copy.appRetentionTitle, facts: page.retention)
                Facts(title: copy.appDeviceStorage, facts: page.storage)
                LedgerLink(text: copy.appDeviceStorageDetails, url: page.storageDisclosure)
            }
        }
        .accessibilityIdentifier(id)
    }
}

/// What a partner's opened line shows, from a registered partner's page or a custom partner's.
private struct PartnerPage {
    var note: String? = nil
    let privacyPolicy: URL?
    var legitimateInterestClaim: URL? = nil
    let consentPurposes: [String]
    let legitimateInterestPurposes: [String]
    var notAllowedPurposes: [String] = []
    var specialPurposes: [String] = []
    let features: [IABDefinitionContent]
    let specialFeatures: [(label: String, value: String?)]
    let dataCategories: [String]
    let retention: [(label: String, value: String?)]
    let storage: [(label: String, value: String?)]
    var storageDisclosure: URL? = nil

    @MainActor init(_ vendor: IABVendorContent, iab: IABDraftHandle) {
        let copy = iab.draft.iabCopy
        privacyPolicy = vendor.privacyPolicy
        legitimateInterestClaim = vendor.legitimateInterestClaim
        consentPurposes = vendor.consentPurposes
        legitimateInterestPurposes = vendor.legitimateInterestPurposes
        notAllowedPurposes = vendor.notAllowedPurposes
        specialPurposes = vendor.specialPurposes
        features = vendor.features
        specialFeatures = Self.optIns(ids: vendor.specialFeatureIds, names: vendor.specialFeatures, iab: iab)
        dataCategories = vendor.dataCategories
        // No retention row means the partner gave none. No storage row means it stores nothing.
        retention = Self.facts(vendor.retention, empty: copy.appRetentionNotProvided)
        storage = Self.facts(vendor.storesOnDevice ? vendor.storage : [], empty: copy.appNoDeviceStorage)
        storageDisclosure = vendor.storageDisclosure
    }

    @MainActor init(_ vendor: IABCustomVendorContent, iab: IABDraftHandle) {
        let copy = iab.draft.iabCopy
        note = vendor.note
        privacyPolicy = vendor.privacyPolicy
        consentPurposes = vendor.consentPurposes
        legitimateInterestPurposes = vendor.legitimateInterestPurposes
        features = vendor.features
        specialFeatures = Self.optIns(ids: vendor.specialFeatureIds, names: vendor.specialFeatures, iab: iab)
        dataCategories = vendor.dataCategories
        retention = Self.facts(vendor.retention, empty: copy.appRetentionNotProvided)
        storage = Self.facts(vendor.storesOnDevice ? vendor.storage : [], empty: copy.appNoDeviceStorage)
    }

    /// Each special feature the partner uses, with the person's opt-in for it in the draft.
    @MainActor private static func optIns(ids: [Int], names: [String], iab: IABDraftHandle) -> [(label: String, value: String?)] {
        let copy = iab.draft.iabCopy
        let selected = iab.choices.specialFeatureOptIns
        var result: [(label: String, value: String?)] = []
        for (id, name) in zip(ids, names) {
            result.append((label: name, value: selected.contains(id) ? copy.appOn : copy.appOff))
        }
        return result
    }

    /// The partner's own rows, or one line saying it gave none.
    private static func facts(_ rows: [IABVendorContent.Row], empty: String) -> [(label: String, value: String?)] {
        var result: [(label: String, value: String?)] = []
        for row in rows { result.append((label: row.label, value: row.value)) }
        if result.isEmpty { result.append((label: empty, value: nil)) }
        return result
    }

    /// Plain names as lines that share one value, such as "No choice".
    static func facts(_ names: [String], value: String?) -> [(label: String, value: String?)] {
        var result: [(label: String, value: String?)] = []
        for name in names { result.append((label: name, value: value)) }
        return result
    }
}
```

| Member                                         | Contents                                                                                                                                           |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `firstLayer`                                   | Description with partner count, partner link text, purpose/stack summary, and legitimate-interest, scope, and withdrawal statements.               |
| `purposes`                                     | Declared purposes with descriptions, legal text, illustrations, partner counts, consent switches, and legitimate-interest switches where declared. |
| `specialFeatures`                              | Declared special features with opt-in switches.                                                                                                    |
| `specialPurposes`, `features`                  | Non-toggleable partner declarations. Show `specialPurposesExplanation` and `featuresExplanation` alongside them and on vendor detail views.        |
| `stacks`                                       | Vendor list stacks with grouped purposes and special features.                                                                                     |
| `vendors`, `vendors(purposeId:)`, `vendor(_:)` | Registered partners sorted by name with legal bases after publisher restrictions, switches, status, and `details`.                                 |
| `customVendors`                                | Non-IAB partners with `customVendorsHeading` and `customVendorsNotice`.                                                                            |
| `adTechProviders`                              | Google Additional Consent providers with `adTechProvidersHeading` and `adTechProvidersNotice`.                                                     |
| `publisherRestrictions`                        | Policy publisher restrictions (already applied to vendor rows).                                                                                    |
| `consentStorage`                               | Maximum retention period of the TC String on the device.                                                                                           |

Render a switch only when a vendor's `consent` or `legitimateInterest` is non-`nil`. The core rejects saves that enable an empty basis. Setting `legitimateInterest` to `false` records an objection; purposes 1 and 3 through 6 never use legitimate interest.

`acceptAll()` and `rejectAll()` on the draft stage choices without saving until `save()`. First decisions open with every consent off, registered vendors' legitimate interests unobjected, and custom partners' legitimate interests off. The core validates every ID and basis, encodes the TC String and Additional Consent string, and mirrors `IABTCF_*` keys. Gate ad SDKs on committed decisions (`ConsentGate` or `isIABAllowed`), never on draft rows.

### Required IAB disclosures

The core satisfies IAB Europe signal checks from `packages/native-protocol/iab/tcf-policy-checks.json` (T1, T3, T4, T6 to T13, P13, P21, P29). Complete CMP registration (T5) with IAB Europe and render the remaining UI checks:

| Check           | Required UI                                                                                                                                  |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| P1, P2          | Cover most of the screen on the first layer, leaving terms and privacy policy accessible.                                                    |
| P3, P4, P5, P12 | Render `firstLayer.description` including the partner count.                                                                                 |
| P6              | Render `firstLayer.partnersLink` as a link opening your partner list.                                                                        |
| P7              | Render every item in `firstLayer.summary`.                                                                                                   |
| P8, P9          | Render `firstLayer.scope` and `firstLayer.withdraw`.                                                                                         |
| P10, P11, P32   | Give Accept all and Reject all equal styling and at least 5:1 contrast, plus Customize (`ConsentActions` keeps widths equal).                |
| T2              | Wire Reject all to `rejectAll()` on the scope to withdraw every consent.                                                                     |
| P14, P15        | Render purpose and feature names, descriptions, and illustrations unchanged, with no switch on features.                                     |
| P16             | Place `adTechProviders` and `customVendors` in separate sections with their headings and notices.                                            |
| P17, P22        | Render `firstLayer.legitimateInterestNotice`, `legitimateInterestExplanation`, and each vendor's legitimate-interest purposes in `details`.  |
| P18, P23        | Render `rightToObject` and legitimate-interest switches on each purpose and vendor.                                                          |
| P19             | Per vendor `details`: privacy policy link, consent and LI purpose lists, special purposes, features, special features, and consent switches. |
| P20             | Render a switch for each row in `specialFeatures`.                                                                                           |
| P25             | Show `partnersNote` or both partner counts on each purpose.                                                                                  |
| P26             | Show the legitimate-interest claim link in `details`.                                                                                        |
| P27, P28        | Show retention and data categories in `details`.                                                                                             |
| P30             | Show `consentStorage`.                                                                                                                       |
| P31             | Keep a standing Privacy settings entry in your app's settings.                                                                               |

## Keep custom screens accessible

Both headless blocks announce save results and errors to VoiceOver once, even when multiple blocks share a draft. `HeadlessConsentPreferences` also routes the VoiceOver escape gesture through `requestClose()`. Add these modifiers to finish accessibility:

| API                      | Purpose                                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------ |
| `.consentPane(_:)`       | Announces a new screen and moves VoiceOver focus into it.                                              |
| `.consentInitialFocus()` | Focuses the heading or first control when the screen opens.                                            |
| `ConsentActions { }`     | Gives paired actions equal width and stacks them at accessibility Dynamic Type sizes or narrow widths. |

Use Dynamic Type styles, let rows expand, and test at the largest accessibility text size.

## Run the custom UI example

`packages/swift/Examples/custom-consent` implements a complete custom UI built exclusively from these blocks. Follow its README to generate and run the project; pass `--stock` to compare against stock screens side by side.

## Keep SDK gates current

`isAllowed(.analytics)` performs a synchronous cached Boolean read. Use `decision(for: .analytics)` when you need to distinguish `.pending` from `.denied`. Keep optional work disabled in both states.

For an SDK that must start and stop as consent changes, retain a gate subscription for the service's lifetime:

```swift title="Sources/app-consent-model.swift"
measurementGate = installed.gate(ConsentCategory.analytics) { [measurement] decision in
    // The callback can run on any queue. This service synchronizes its own state.
    measurement.apply(decision)
}
```

The gate delivers the current decision immediately on registration and on every change. Retain the returned `ConsentSubscription` while you want updates; releasing it or calling `cancel()` ends the subscription. Capture owners weakly inside closures to avoid retain cycles.

Gate callbacks can run on any queue, so synchronize access to your service state. For UI state, observe `PublishedConsent` (or `ObservableConsent` on iOS 17+), which publishes on the main actor:

```swift title="Sources/app-consent-model.swift"
// PublishedConsent updates on the main actor, so this sink needs no hop.
// `$snapshot` delivers the current value first, then each new revision.
let state = PublishedConsent(core: installed)
snapshotUpdates = state.$snapshot.sink { [weak self] in self?.receive($0) }
self.state = state
```

UIKit controllers can subscribe to `decisionPublisher(for:)` on the main thread. Always disable vendor auto-initializers and invoke the vendor's disable, stop, or reset API on withdrawal.

## Start a draft from recorded choices

When building a custom form directly on the core APIs, seed controls from `snapshot.explicitChoice` and record the snapshot revision:

```swift title="Sources/headless-preferences.swift"
struct CategoryDraft {
    let revision: Int
    var analytics: Bool

    init(snapshot: ConsentSnapshot) {
        revision = snapshot.revision
        // Seed from the recorded choice, never from effective permissions.
        analytics = snapshot.explicitChoice?.categories[.analytics]?.value ?? false
    }

    func commit(to core: ConsentCore) -> CommitResult {
        core.save(.custom([.analytics: analytics]), expectedRevision: revision)
    }
}
```

Switch changes edit the draft only; nothing saves until the user taps Save or Reject. Enable editing only when the core is ready, the category is in scope, and no restriction blocks it. Do not use a category-only form under an IAB policy.

## Save without losing refused drafts

Commit on a background worker and dismiss the form only when the native result is `.committed`:

```swift title="Sources/headless-preferences.swift"
private func save() {
    guard !pending, canEdit else { return }
    pending = true
    let capturedDraft = draft
    Task { @MainActor in
        let result = await Task.detached(priority: .userInitiated) {
            capturedDraft.commit(to: core)
        }.value
        pending = false
        if result.status == .committed {
            dismiss()
        } else {
            // Keep the draft. A refused or failed write does not become a grant.
            error = result.error?.code == "concurrent-change"
                ? "Settings changed while you were editing. Reload current choices before saving."
                : "Couldn't save your choices. Nothing changed. Try again."
        }
    }
}
```

Passing `expectedRevision` prevents stale drafts from overwriting newer choices. On `concurrent-change`, keep edits visible and prompt the user to reload settings. On storage errors, retain the draft and offer Retry. Disable duplicate saves and dismissal while a save is active.

`.committed` confirms durable local storage. Delivery to Inth happens later: `pendingSaveCount()` reports the records still waiting to go out.

## Gate a vendor your policy does not list

Declare a vendor in code to give it a gate and a switch, as the web SDK's `vendors` option does. Its gate follows its category until the person switches the vendor off:

```swift
var configuration = InthAppleConfiguration(projectURL: "https://your-project.inth.app")
configuration.codeVendors = [
    CodeVendor(
        id: "acme-chat",
        category: .marketing,
        name: "Acme Chat",
        privacyPolicyUrl: "https://acme.example/privacy"
    ),
]

if core.has(.service("acme-chat")) {
    AcmeChat.start()
}
```

`codeVendors()` lists the vendors to show switches for in your preferences screen, with `refused` for each. Save the switch positions with `saveCodeVendors(["acme-chat": false])`. A refused vendor's gate stays closed even while its category is granted.

* The refusal is kept on this device only. It is not sent to Inth, and `reset()` forgets it. `snapshot().refusedServices` lists the refused ids.
* The vendor's category is offered in the choice controls, so you don't need to add it to `consentCategories` as well.
* The `id` must be a lowercase slug: letters, digits and `-`, up to 64 characters. Any other id gets no switch and a closed gate.
* A vendor whose id your policy already holds is the policy's: its own switch and gate decide it.
* A `necessary` vendor, or one declared `disabled`, is listed without a switch.
* Under an IAB policy, `codeVendors()` is empty.
* The stock `InthConsentUI` screens do not show these switches yet. Draw them in your own preferences screen.

## Offer an opt-out link

Under a policy with opt-out rights, such as California's, add `PrivacyChoicesLink` as a row in your app's settings list beside **Privacy settings**. The stock screens draw no Privacy Choices link over your app, so this row is where people find it:

```swift
Section { PrivacyChoicesLink() }
```

The policy decides its title: a right with the California privacy options icon names it, and otherwise it reads "Your Privacy Choices" with the CPPA opt-out icon after the title (before it in right-to-left languages). A tap opens **Privacy settings**, and it shows nothing when settings hold no choice. To offer a one-tap opt-out from your own button with stock confirmation UI, call `ConsentPrompt.current?.optOut()` while `.inth(...)` is mounted.

For custom opt-out UI without the stock confirmation, read `optOutState()` and call `optOut()` directly:

```swift
let state = core.optOutState()
if state.available {
    if state.honored {
        // Show "You opted out". Offer to opt back in only when state.lock is nil.
    } else {
        Button("Do Not Sell or Share My Personal Information") {
            Task { _ = await core.optOut(uiSource: .widget) }
        }
    }
}
```

`optOut()` exercises every right the policy offers. It answers `.notAvailable` when no policy is ready or the policy has no opt-out right.

To opt back in, show your own confirmation first, then call `optIn()`. It completes a two-step lift in one call. It refuses with `.gpcActive` while Global Privacy Control holds the right, and with `.heldByAccount` when the person's account still holds it. Don't ask the person to opt back in before `state.optInPromptAllowedAt`, 366 days after the opt-out.

| `optOutState()` field            | Meaning                                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------- |
| `available`                      | The policy offers an opt-out right.                                                   |
| `honored`                        | A right is exercised, or a privacy signal holds one.                                  |
| `via`                            | `.request` when the person opted out, `.signal` when a signal holds it.               |
| `lock`                           | `.gpcActive` or `.heldByAccount` when this device cannot lift it.                     |
| `categories`, `decidingCategory` | The categories the opt-out switches off, the deciding one first.                      |
| `optInPromptAllowedAt`           | Earliest time to ask the person to opt back in.                                       |
| `scope`                          | `.account` when the person's account holds it, `.browser` when only this device does. |
| `source`                         | `.click`, `.gpc`, `.account` or `.api`: how it reached this device.                   |
| `at`, `reference`                | When it was recorded, and the request id of the opt-out this device sent.             |
| `rights`                         | The refused rights: `.sale`, `.share`, `.targetedAds`.                                |

`OptOutReceipt(state, copy: .forLanguage("en"))` words the same receipt the stock confirmation shows: title, status, sentence and the recorded time.

Until the policies session has started, these calls answer `.notAvailable`, `.notOptedOut` and an unavailable state.

## Report choices and impressions

`eventStream` carries the same three events the web SDK sends as `onChoiceRecorded`, `onSurfaceShown` and `onPermissionsChanged`:

```swift
for await event in core.eventStream {
    switch event {
    case let .surfaceShown(shown):
        analytics.track("consent_prompt_shown", ["surface": shown.surface.rawValue])
    case let .choiceRecorded(choice):
        analytics.track("consent_choice", [
            "action": choice.consentAction.rawValue,
            "surface": choice.uiSource.rawValue,
            "timeToDecisionMs": choice.timeToDecisionMs as Any,
        ])
    case let .permissionsChanged(change):
        if change.previous.marketing, !change.snapshot.effectivePermissions.marketing {
            adSDK.stop()
        }
    default:
        break
    }
}
```

| Event                 | Sent when                                                                                                                                                          | Payload                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| `.surfaceShown`       | The banner is owed on a ready session for the first time since the core started.                                                                                   | `surface`, `shownAt`, `snapshot`, `experiment`                                                     |
| `.choiceRecorded`     | An accept, reject, save or close records a decision for at least one optional category. An opt-out, an acknowledgement or a close that refuses nothing sends none. | `snapshot`, `confirmed`, `actionAt`, `uiSource`, `consentAction`, `timeToDecisionMs`, `experiment` |
| `.permissionsChanged` | `effectivePermissions` changes by value: a choice, a new policy, an expiry or a privacy signal.                                                                    | `snapshot`, `previous`                                                                             |

`snapshot.surfaceShownAt` holds the banner's first impression; it lasts until the app quits and is not stored. `timeToDecisionMs` is the time from that impression to the action, and is `nil` when the action came from a custom UI or a surface that was never shown. The dialog is shown by `InthConsentUI`, which does not report it to the core yet, so `.surfaceShown` names only the banner for now.

## Run the lower-level form example

Open `packages/swift/Examples/swiftui-consent` and launch with `--headless` in the scheme's Run arguments to test `Sources/headless-preferences.swift` without mounting `ConsentPresenter` or `.inth`. Apps that ship only custom core-based UI can omit `InthConsentUI`.

Verify refusal, grant, withdrawal, concurrent changes, and relaunch against your real SDKs using the [mobile verification checklist](./verify.md).
