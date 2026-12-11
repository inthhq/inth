---
packages:
  "group:sdk": patch
---

### Keep Reject and Accept in place when Customize opens

The consent prompt's footer buttons now keep one order on every surface. Reject and Accept no longer swap sides when a visitor opens Customize.

- On a wide card, bar or top or bottom drawer, the settings footer reads `Save choices … Reject all · Accept all`, the same layout as the first layer's `Customize … Reject all · Accept all`. Tab order follows: Save, Reject, Accept. The preference widget's footer uses the same order.
- A bar stacked at 720px or narrower, and a pill at 600px or narrower, put Reject and Accept on the first row, half each, with Customize full width below. Before, all three shared one row.
- On a phone, and in a start or end drawer, Reject and Accept share the first row and Save choices or Customize takes the full row below, as before.
