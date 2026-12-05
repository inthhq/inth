---
packages:
  "@inth/nitro-ui": minor
---

### NitroUI: `ConsentBanner` is a full page by default, with a card on request

`ConsentBanner` now draws the first layer and the notice as the SwiftUI and Compose screens and the React Native components do. By default it is a full page under every policy: your app's name (or the Inth wordmark) over a large title, centred, the text scrolling under them, and a footer that stays put with Customize first, then Reject all beside Accept all. Customize unfolds the settings in place, under a control that folds them back, instead of opening a second surface. Pass `presentation="card"` for a card at the bottom of the screen over your app, and `brand={{ name }}` for your app's name above the full page's title.

The policy's layout settings don't choose the surface, but its blocking rule still applies. A first layer that does not block gets a × that closes it without recording a choice; the card leaves your app usable. A blocking one has no ×, and the card dims your app behind it. A notice never blocks.

The "Consent by" pill floats 8 above the full page's footer, or above the card's top edge, at the end side.
