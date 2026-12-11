---
packages:
  "group:sdk": patch
---

### Give the bar and the Pill one button layout on every phone

On a screen up to 640px wide, the inset bar, the flush bar and the Pill now put Reject and Accept on one row and Customize below them, as the card's phone footer does. Before, they chose by their own width, so phones a few pixels apart got different layouts: at 375px the flush bar kept all three buttons on one row while the inset bar and the Pill stacked them, and at 390px only the Pill stacked. A bar or Pill in a container 360px wide or narrower, or at 400% zoom, still stacks. Desktop keeps its one-row bar.
