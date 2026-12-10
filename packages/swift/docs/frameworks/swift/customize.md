---
title: Customize
description: Style Inth's native SwiftUI and UIKit consent screens with
  ConsentTheme colors, typography, spacing, slots, layout, and copy.
group: frameworks
---

Pass a `ConsentTheme` to style Inth's native consent screens in SwiftUI and UIKit while the native presenter handles drafts, saving, and navigation.

## Set your app's theme

Create `AppConsentTheme.swift` in your app target to set your app identity, light and dark colors, spacing, typography, slot overrides, and attribution:

```swift title="AppConsentTheme.swift"
import InthConsentUI
import SwiftUI

enum AppConsentTheme {
    static var value: ConsentTheme {
        var theme = ConsentTheme.default
        theme.brand = .init(name: "My app", markImageName: "AppPrivacyMark")
        theme.copy = .init(
            headline: "Your privacy choices",
            introduction: "Choose whether this app may measure usage and personalize marketing. You can change your choices in Privacy settings."
        )
        theme.colors.primary = ConsentThemeColor(light: 0x2255CC, dark: 0xADC6FF)
        theme.colors.textOnPrimary = ConsentThemeColor(light: 0xFFFFFF, dark: 0x10234D)
        theme.radius.md = 16
        theme.spacing.lg = 28
        theme.typography.headlineFont = .serif
        theme.typography.fontSize.base = 18
        theme.slots[.buttonSecondary] = .init(borderRadius: 26)
        return theme
    }
}
```

Replace `My app` with your app name and add an `AppPrivacyMark` asset to your asset catalog (or pass an existing asset name). Write an introduction that matches the categories in your policy.

Pass the theme to `.inth` from the [Swift quickstart](./quickstart.md):

```swift title="MyApp.swift"
ContentView()
    .inth(
        configuration,
        privacyPolicyURL: privacyPolicyURL,
        theme: AppConsentTheme.value
    )
```

`ConsentRootViewController` accepts the same `theme` argument in UIKit. `colors.primary` styles switches, links, and Save, while Accept all and Reject all always share `colors.decision` and `colors.textOnDecision`.

## Choose what to change

| Setting                                    | Purpose                                                                                                   |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `brand.name`, `brand.markImageName`        | App name and mark above the headline                                                                      |
| `brand = .hidden`                          | Hide the app identity header                                                                              |
| `copy.headline`, `copy.introduction`       | First-layer headline and body text                                                                        |
| `colors.canvas`, `surface`, `surfaceMuted` | Page, card, and secondary backgrounds                                                                     |
| `colors.text`, `textMuted`                 | Primary and supporting text                                                                               |
| `colors.primary`, `textOnPrimary`          | Links, switches, and Save action                                                                          |
| `colors.decision`, `textOnDecision`        | Shared fill and label for Accept all and Reject all                                                       |
| `radius.md`                                | Card and button radius (`radius.sm` and `radius.lg` inherit it until set)                                 |
| `spacing.xs` to `spacing.xl`               | Page gutters, section gaps, and padding                                                                   |
| `typography.fontSize.sm`, `.base`, `.lg`   | Supporting, body, and headline sizes (`nil` keeps the system style)                                       |
| `typography.fontFamily`                    | Bundled font for every text role except the headline                                                      |
| `typography.headlineFont`                  | System sans, serif, rounded, or a bundled headline font                                                   |
| `slots`                                    | Overrides for `.consentBannerTitle`, `.consentBannerDescription`, `.buttonPrimary`, or `.buttonSecondary` |
| `presentation`                             | `.fullPage` (default) or `.card` for the first layer and the notice                                       |
| `appearance`                               | `.system` (default) or `.paper` stock color palette                                                       |
| `savePlacement`                            | `.top` (default) or `.bottom` position for Save in Privacy Settings                                       |

## Policy appearance

A policy published from the Inth dashboard can carry its own look: a light and dark palette, card and button corners, a button style and an emphasis. The stock screens draw it under your theme, as the web SDK does. Any color or radius you set in your `ConsentTheme` wins; every field you leave at its stock value takes the policy's. The policy's button style applies to Accept all, Reject all and the notice's acknowledge button; Customize stays the outlined secondary button.

## Place Save Settings

```swift
ConsentTheme.current = ConsentTheme(savePlacement: .bottom)
```

Privacy Settings pins Reject All and Accept All together at the bottom. By default, Save sits in the trailing navigation bar to leave more room for the list. Setting `.bottom` places a full-width Save Settings button below the other two actions. At accessibility text sizes, Save always moves to the bottom.

## The first layer

The first layer is a full page under every policy. Banners and floating cards suit a web page, not a phone. The page shows your brand, a large title, the policy's description and any first-layer content, which scrolls. A sticky footer holds Customize, outlined, and then Reject all and Accept all at equal weight. Customize unfolds Privacy Settings in place under the same title, under every policy; Back folds them closed. A notice gets the same page, with its actions in the footer and always a close button. In Privacy Settings, Reject all and Accept all keep the first layer's look, over Save.

### Show a card instead

Your app chooses the presentation in code. The full page is the default. To draw the first layer and the notice as a card at the bottom of the screen instead, set `presentation`:

```swift
ConsentTheme.current = ConsentTheme(presentation: .card)
```

The card has your logo and name, the title, the description, any first-layer content and the privacy policy link, over the same footer as the page. The "Consent by" pill floats above the card's top edge. Customize still opens Privacy Settings over the whole screen; closing them returns to the card. In `Info.plist`, set `com.inth.consent.presentation` to `card`. The retired `com.inth.consent.firstLayer` key still reads: `page` as the full page, `sheet` and `prompt` as the card.

### What the policy decides

On mobile, a policy's layout settings (its container, position and edge style) do not apply: the app chooses the presentation. The policy still decides whether the first layer blocks the app:

* A policy that does not block gives the page, and the card, a close button at the top end, and the card leaves your app usable behind it. The close button closes the first layer without recording a choice. The prompt stays owed but does not open again by itself; call `presentPrompt()` to show it again. When the policy's presentation adds a Close control, the button uses it, and the policy decides what closing records.
* A policy that blocks has no close button. The card dims your app behind it and closes only with a choice.

A policy rule's `surface` still reaches the snapshot as `snapshot.resolution.surface` and `snapshot.resolution.layout`; read them if you present your own UI.

`appearance` picks the base palette. `system` (default) uses platform backgrounds, text colors, and your app's `AccentColor` bundle asset (falling back to system blue), centers the page, and falls back to your app name and icon whenever `brand` fields are unset. Accept all and Reject all darken your accent color until white text reaches 5:1 contrast. `paper` applies the warm paper and ink palette. Explicit colors you set always win.

Token names match web tokens (`primary` maps to `--inth-primary`, `radius.md` maps to `--inth-radius-md`). `typography.fontSize` scales grouped styles (`sm` for subheadline/footnote/caption, `base` for body/headline, `lg` for large title) while preserving Dynamic Type scaling. `spacing` leaves control padding untouched to protect tap targets. Slot fields (`color`, `backgroundColor`, `borderRadius`, `fontSize`) override one part; `buttonPrimary` falls back to stock decision colors if contrast drops below 5:1.

`ConsentThemeColor` takes sRGB `0xRRGGBB` values for `light` and `dark` (omitting `dark` reuses `light`). Always check contrast in both modes. Hiding app identity with `.hidden` does not hide provider attribution.

## Configure via Info.plist

Without an explicit modifier theme, the presenter reads `ConsentTheme.current` overlaid with `Info.plist` keys. Set `ConsentTheme.current` once at launch before constructing the root view. An explicit modifier theme takes highest priority.

| `Info.plist` key                                       | Value                                             |
| ------------------------------------------------------ | ------------------------------------------------- |
| `com.inth.consent.brandName`                           | App name                                          |
| `com.inth.consent.brandMark`                           | Image asset name                                  |
| `com.inth.consent.primary`                             | `#RRGGBB` or `#RRGGBB,#RRGGBB` for `light,dark`   |
| `com.inth.consent.textOnPrimary`                       | Label color in the same format                    |
| `com.inth.consent.radiusMd`, `spaceLg`, `fontSizeBase` | Point value (other steps follow the same pattern) |
| `com.inth.consent.buttonPrimary.borderRadius`          | Slot override as `<slot>.<field>`                 |
| `com.inth.consent.headline`                            | First-layer headline                              |
| `com.inth.consent.introduction`                        | First-layer introduction                          |
| `com.inth.consent.presentation`                        | `fullPage` or `card`                              |
| `com.inth.consent.appearance`                          | `system` or `paper`                               |
| `com.inth.consent.savePlacement`                       | `top` or `bottom`                                 |

See `ConsentTheme.InfoPlistKey` for the complete list of keys.

## The "Consent by" tag

The tag is a small pill that floats 8 points above the sticky footer, at its end side, as the web's tag does. It names the consent provider and opens its site. It always draws the Inth mark. The Inth backend decides whether it shows: your project's branding setting `none` hides it, and every other value shows it. Under `none`, the page also shows no logo above the title unless you set a brand mark or your app has an icon. No theme field or `Info.plist` key changes it. The retired `branding`, `brandingProvider`, `brandingName` and `brandingMark` keys are ignored.

## Account for language and screen size

Stock screens pull labels from `@inth/sdk/translations` using the policy's served language (or `overrides.language` in `InthAppleConfiguration`), falling back to English if unavailable. IAB screens follow the served vendor list's language.

`ConsentTheme.Copy` overrides only the first-layer headline and introduction. Leave fields `nil` to keep translated stock copy; any string you pass displays verbatim in every language.

The presenter adapts to Dynamic Type, safe areas, and window geometry, placing compact attribution beside the actions when side-column space permits and falling back inline otherwise. Test light mode, dark mode, largest Dynamic Type sizes, compact and wide windows, and VoiceOver after theme changes. For custom layouts or controls, use [Build your own UI](./headless.md).
