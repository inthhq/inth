---
packages:
  "@inth/react-native": minor
---

### React Native: `ConsentBanner` is a full page by default, with a card on request

`ConsentBanner` now draws the first layer and the notice as the SwiftUI and Compose screens do. By default it is a full page under every policy: your logo (or the Inth mark) and a large title centred, the text scrolling under them, and a footer that stays put with Customize first, then Reject all beside Accept all. For a notice, the footer holds the notice's actions. Customize unfolds the settings in place. Pass `presentation="card"` for a card at the bottom of the screen over your app, and `brand={{ mark, name }}` for your logo above the full page's title.

The policy's layout settings no longer choose the surface, but its blocking rule still applies. A first layer that does not block gets a × that closes it without recording a choice; the card leaves your app usable. A blocking one has no ×, and the card dims your app behind it. A notice never blocks.

The "Consent by" pill floats 8 above the full page's footer, or above the card's top edge, at the end side.
