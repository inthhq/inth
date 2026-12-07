---
packages:
  "@inth/react-native": patch
---

### Android: choose the full page or a card for the consent screens

`ConsentTheme.presentation` picks how the first layer and the notice show: `Presentation.FullPage`, the default, or `Presentation.Card`, a rounded card at the bottom of the screen with your mark and name, the title and text, the TCF disclosure under an IAB TCF policy, and the same actions as the page. The "Consent by" pill floats above the card's top edge.

The policy's container, position and edge style don't apply on mobile; its blocking rule does. Under a policy that doesn't block, the card leaves the app usable and has a close button that records nothing. Under one that blocks, a scrim covers the app and the card waits for a choice.

The `com.inth.consent.PRESENTATION` metadata key (`fullPage` or `card`) sets it. Without it, the older `FIRST_LAYER` key is read: `page` is the full page, `sheet` and `prompt` the card. `ConsentTheme.firstLayer` and `ConsentTheme.FirstLayer` are removed.

The Expo plugin's theme takes `presentation: 'fullPage' | 'card'` and writes `com.inth.consent.presentation` and `com.inth.consent.PRESENTATION`; `CONSENT_PRESENTATIONS` and `ConsentPresentation` are exported. `firstLayer` still writes the retired key, which the native presenters read only when `presentation` is unset.
