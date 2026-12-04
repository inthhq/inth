---
packages:
  "group:sdk": patch
---

### React banner stays closed after an early Accept or Reject

On a server-rendered React page (Next.js, TanStack Start), the consent session starts only when the visitor first acts. An Accept or Reject tapped on the banner before then was applied at once and recorded once the session started, but the banner opened again over the page as the session started, and stayed open. On a slow phone the window lasts seconds. The banner now stays closed while the session starts and records the tap.
