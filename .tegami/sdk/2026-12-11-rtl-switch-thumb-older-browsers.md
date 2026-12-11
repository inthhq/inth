---
packages:
  "group:sdk": patch
---

### Keep switch thumbs inside their tracks in right-to-left copy on older browsers

In Arabic, Hebrew, Persian and other right-to-left languages, a checked switch's thumb slid about 14px outside its track on Chrome and Edge before 120 and Safari before 16.4. The same browsers also put the dialog's segmented-control thumb outside the control and left end-pointing chevrons unmirrored. The right-to-left rules used `:dir(rtl)`, which those browsers skip, so the left-to-right offset applied.

These parts now read their direction from the nearest `dir` attribute. An English dialog on a page with `<html dir="rtl">` still moves its thumbs to the right. Current browsers render the same as before.
