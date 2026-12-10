---
title: IAB GPP
description: Enable IAB Global Privacy Platform strings in Swift apps and
  inspect the IABGPP_* keys the native engine writes.
group: frameworks
---

Enable the IAB Global Privacy Platform (GPP) string on mobile so ad SDKs read standard `IABGPP_*` keys alongside `snapshot.gppString`. GPP is off until you configure it on the native engine.

## What GPP does on a device

With GPP enabled, the native engine builds an IAB Global Privacy Platform string for the visitor's current state, exposes it as `snapshot.gppString`, and writes standard `IABGPP_*` keys to `UserDefaults` alongside `IABTCF_*`. Ad SDKs such as Google Mobile Ads and Prebid Mobile read `IABGPP_HDR_GppString` and `IABGPP_GppSID`.

The device encodes the same sections as the web SDK:

* **US state sections (`usca`, `usva`, `usco` and 13 more, sections 8 to 23).** A US visitor gets their state's section.
* **US National (`usnat`, section 7).** MSPA US National version 2, for a US visitor whose state has no section, or for every US visitor with `usApproach` set to `national`.
* **TCF EU (`tcfeuv2`, section 2).** The committed TC String unchanged.

GPP stays off until you enable it. Enabling a US section declares that your app displays sale, sharing, and targeted advertising opt-out notices.

## Turn GPP on

Enable GPP with the default options by passing `GPPOptions()` to `InthAppleConfiguration(gpp:)`:

```swift
let configuration = InthAppleConfiguration(
    projectURL: "https://your-project.inth.app",
    gpp: GPPOptions()
)
```

<ProjectUrlHint>
  Replace `https://your-project.inth.app` with your Inth project URL.
</ProjectUrlHint>

## GPP options

| Option             | Default     |
| ------------------ | ----------- |
| `mspaMode`         | unset       |
| `optOutCategories` | `marketing` |
| `tcf`              | `true`      |
| `usApproach`       | `.state`    |
| `usFallback`       | `.usnat`    |

* **`mspaMode`.** Accepts `opt-out-option` or `service-provider`. Set it only if you signed the IAB Multi-State Privacy Agreement; the transaction is then reported as covered. In `service-provider` mode, opt-outs and notices are reported as not applicable.
* **`optOutCategories`.** Not read under a policy from `/v1/consent/init`: the policy's rights and gates decide the opt-outs, as on web.
* **`tcf: false`.** An `iab` policy gets no section.
* **`usApproach`.** `.state` sends the visitor's state section. `.national` sends US National to every US visitor; the MSPA reserves it for signatories that chose the national approach.
* **`usFallback`.** Under `.state`, what a US visitor with no state section gets: `.usnat` for US National, `.none` for no section.

## How the policy selects a section

Nothing is written until the engine is ready, matches a policy, and that policy turns GPP on with an `iab-gpp` adapter:

| Policy and visitor                                                           | Section                                                                  |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| IAB TCF policy, after the visitor saved an IAB choice                        | TCF EU (2), using the committed TC String                                |
| IAB TCF policy, before any IAB choice                                        | None                                                                     |
| IAB TCF policy with `tcf: false`                                             | None                                                                     |
| Any other policy, visitor in a US state with a section                       | That state's section, or US National with `usApproach: national`         |
| Any other policy, visitor in the US with no state section or no known region | US National (7), or none with `usApproach: state` and `usFallback: none` |
| Visitor outside the US                                                       | None                                                                     |

Country and region come from the app's `country` and `region` overrides if set, otherwise from `/v1/consent/init`. When no section applies, `gppString` is `null` and the engine clears every `IABGPP_*` key.

## What a US section reports

* `SaleOptOut`, `SharingOptOut`, and `TargetedAdvertisingOptOut` are `1` (opted out) when the visitor used the opt-out right, a GPC signal the policy honours is on, or a purpose the policy ties to that activity is not permitted. Otherwise `2`.
* Each opt-out notice is `1` when the policy offers a right over that activity, otherwise `2`.
* `SharingNotice` and `ProcessingNotice` are `1` when the policy has a notice at collection duty or lists any notice, otherwise `2`.
* `Gpc` is `1` while GPC is on, in sections that carry it.
* `MspaCoveredTransaction` is `2` (not covered) unless `mspaMode` is set.
* Sensitive data notices are `1` when the policy offers a sensitive-use right. Sensitive data, known-child and personal data consents are `0` (not applicable). Collect and signal those separately if your app processes sensitive data.

Both web and mobile Inth encode US National version 2 for compatibility with current IAB reference decoders.

## The `IABGPP_*` keys

| Key                                  | Type              | Value                                              |
| ------------------------------------ | ----------------- | -------------------------------------------------- |
| `IABGPP_HDR_Version`                 | String            | `"1"`                                              |
| `IABGPP_HDR_Sections`                | String            | Section IDs joined with `_`, such as `"8"`         |
| `IABGPP_HDR_GppString`               | String            | Full GPP string                                    |
| `IABGPP_GppSID`                      | String            | Active section IDs, matching `IABGPP_HDR_Sections` |
| `IABGPP_2_String`, `IABGPP_8_String` | String            | Individual section strings, keyed by section ID    |
| `IABGPP_2_TCString`                  | String            | TC String under the TCF EU section key             |
| `IABGPP_TCFEU2_*`                    | Integer or String | `IABTCF_*` consent values mapped to GPP naming     |

IAB defines no per-field keys for the US sections. Read `IABGPP_[ID]_String` or decode the full GPP string.

## Verify the signal

Read the string with `snapshot().gppString`. It returns `null` when GPP is off or no section applies.

For a California visitor under an opt-out policy, `IABGPP_GppSID` is `"8"` (`usca`). After the visitor uses the opt-out right, `SaleOptOut` and `SharingOptOut` in `IABGPP_8_String` change from `2` to `1`.

GPP communicates user choices to ad SDKs; it does not block SDK execution on its own. Continue gating SDKs with native consent gates.
