---
packages:
  "group:sdk": patch
---

### Astro and the browser SDK show the IAB banner's "+N more" chip

The IAB banner's purpose preview ends with a "+2 more" chip in React, Vue, Svelte and Angular. Astro and the browser SDK showed "And 2 more..." instead, on a row of its own, which made their banner taller. They now show the same chip.

Astro's IAB banner also leaves Save and Close out of the page until they show, as the other web SDKs do, instead of keeping them there hidden.
