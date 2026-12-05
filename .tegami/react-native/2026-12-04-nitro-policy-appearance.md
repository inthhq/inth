---
packages:
  "@inth/nitro-ui": patch
---

### NitroUI: the banner draws the policy's appearance

`ConsentBanner` now draws the appearance set in the policy editor for a contract-2 session, as the web and React Native components do: the light and dark palettes, the card and button corners, the button style and the emphasis. They are fallbacks under your theme: a colour or radius you set in `createConsentTheme` wins.

Without a policy look, Customize is outlined in the accent and Reject all and Accept all share one neutral outline. The "Consent by" tag now also reads the session's `branding`.
