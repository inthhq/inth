---
packages:
  "group:sdk": patch
---

### The browser reuses the server's `/init` answer on first load

When a server render resolves first paint through `firstPaintForRequest` (the default for `resolveConsent()` in `@inth/nextjs` and `@inth/tanstack-start`), the state it hands the browser now carries the `/init` answer it resolved with. The browser session answers its first `/init` from it, with no request, when it asks for the same age cell, registration and language and the answer is still valid. A later `/init`, such as after a language change, still asks the backend. The HTML grows by about 6 KB (under 1 KB compressed), and the browser no longer downloads the `/init` response.
