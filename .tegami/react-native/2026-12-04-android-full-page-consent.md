---
packages:
  "@inth/react-native": patch
---

### Android: the stock consent screen is a full page under every policy

The Compose first layer no longer draws a bottom sheet or a centred card. Under every policy it is a full page: your brand, the title, the policy's text, its switches and links, and a pinned footer with Customize (outlined) on its own row over Reject all and Accept all at equal weight. The page is centred as on iOS, under every appearance, with your brand's mark alone above the title. Customize unfolds settings in place under every policy: the first layer's title stays at the top, and Reject all and Accept all keep their first-layer look over Save.

A notice is a full page too, with Customize over the acknowledgement and a close button, since a notice never blocks the app. Closing it records nothing, and the notice does not show again by itself until the app calls `presentPrompt()`.

A policy that does not require blocking the app gives the page a close button at its top end. It closes the page without recording a choice and the prompt does not open by itself again until the policy changes or the app calls `presentPrompt()`. Where the site's presentation offers Close, the button is that Close. A blocking policy has no close button, and system Back no longer dismisses it.

The "Consent by" tag is now a small pill that floats just above the footer at the end side, on the first layer and in Privacy settings, and opens inth.com. `ConsentTheme.firstLayer` and the `com.inth.consent.FIRST_LAYER` metadata key are deprecated and have no effect.
