---
packages:
  "group:sdk": patch
---

### The "Consent by" credit is the floating tag on every surface

The `ConsentWidget` in React, Vue, Svelte and Angular, and the browser script's IAB banner and its reopened view, now show "Consent by [INTH]" as the same floating tag the banner, card, drawer and pill show: a bordered pill 8px off the surface, with a 44px hit area. The widget's tag hangs 8px below the widget, at its end edge. It replaces the tab that was attached to the card's edge. Like the prompt's tag, it opens inth.com (or c15t.com) in a new tab.

Vue's `ConsentTag` draws the floating tag too. Pass a `class` to place it. Its `surface` prop no longer changes anything and is deprecated.
