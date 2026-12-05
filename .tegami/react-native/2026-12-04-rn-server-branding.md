---
packages:
  "@inth/react-native": minor
---

### React Native: the "Consent by" tag follows the backend's branding

`ConsentBanner`, `ConsentDialog` and `ConsentPreferences` now take the "Consent by" tag from the `branding` the Inth backend sends, as SwiftUI and Compose do: `none` hides it, and every other value, `c15t` included, or none shows the Inth mark and links to inth.com. The mobile SDKs draw no c15t mark. Under contract 2 the session's `/init` decides it; otherwise the native snapshot's `branding`.

The tag is now drawn and placed as the web's surface tag: a pill of its own with a hairline border and muted words, 8px off the card and never joined to it. It sits above the banner, a bottom sheet and a centred dialog (out of the flow there, so the card stays centred), and near the bottom of a full-page drawer. It used to be an accent-filled tab welded to the card's edge, hanging below a dialog or sheet.

**Breaking:** the `hideBranding` prop is gone from all three components. Only the backend hides the tag. `ConsentThemeOptions.branding` is deprecated: no renderer reads it any more. The `brandingWordmark` style part is gone, since the tag no longer spells a brand name.
