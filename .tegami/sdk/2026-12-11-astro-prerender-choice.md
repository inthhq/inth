---
packages:
  "group:sdk": patch
---

### Keep the first choice on a prerendered Astro banner

A visitor could press Accept or Reject while the banner was visible and the page was still loading, then see the same banner again. Astro now keeps that choice until the live controls load. It applies the choice only if the prompt still matches the one the visitor saw.
