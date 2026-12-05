---
packages:
  "@inth/react-native": patch
---

### Swift: the consent first layer is a full page under every policy

The stock SwiftUI first layer no longer draws a sheet or a centred card. Under every policy it is a full page: your brand, a large title, the policy's description and any first-layer content, which scrolls, over a sticky footer. The footer holds Customize, drawn as the outlined secondary button, and then Reject all and Accept all at equal weight. Customize unfolds Privacy settings in place under the same title, under every policy, and Reject all and Accept all keep their first-layer look there, over Save. The title, text and identity are centred under every appearance.

- A policy that does not need to block the app gives the page a close button at its top end. It closes the page and records no choice; the prompt stays owed and does not open again by itself until the app calls `presentPrompt()`. Where the policy adds its own Close control, the button sends it, and the policy decides what closing records. A blocking policy has no close button.
- The "Consent by" credit is a pill of its own, as on the web: it floats 8 points above the sticky footer at its end side and opens the provider's site. Branding `none` still hides it.
- A notice is the same full page instead of a card at the bottom of the screen, with its actions in the footer and always a close button, since a notice never blocks. Closing it records nothing; it shows again when the app calls `presentPrompt()`. Persistent links are no longer drawn over the app.
- A notice the person has read no longer disappears at once: the core's session counts it delivered as soon as it is seen, and the notice now stays on screen until the person acknowledges or closes it.
- `ConsentTheme.firstLayer` and the `com.inth.consent.firstLayer` key are no longer read.
