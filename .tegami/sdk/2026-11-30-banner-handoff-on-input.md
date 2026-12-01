---
packages:
  "group:sdk": patch
---

### Next.js and TanStack Start: the banner hydrates at the visitor's first input

When the consent engine loaded after the page, the server-rendered banner was replaced with a client render of the same banner. On a phone that cost a long task while the page was still loading, and the banner's elements were swapped for new ones.

The banner now stays the server's markup until the visitor presses, types or moves focus into it, or until the settings open. It then hydrates in place: the elements stay the same, so keyboard focus stays on the control it reached. An Accept, Reject or dismiss on the server's markup is recorded by the engine without rendering the banner. A banner that blocks the page still hydrates when the engine loads, so its focus trap and scroll lock apply.
