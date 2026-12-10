---
packages:
  "group:sdk": patch
---

### Keep the consent banner clear of the notch on a landscape phone

On a phone held sideways, with `viewport-fit=cover` in the page's viewport tag, the Card, Banner, Pill and Drawer now stay clear of the notch, the rounded corners and the home indicator. Before, they kept their desktop offsets, so their edges and buttons sat under the notch.

The centred Card also clears the home indicator again, and the start and end Drawers clear the top and bottom of the screen. A flush Banner or Drawer still runs its background to the screen edge, and only its content moves in. Desktop layouts and pages without `viewport-fit=cover` do not change.
