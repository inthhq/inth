---
packages:
  "group:sdk": patch
---

### TanStack Start's server function reads the scripts' categories

`createConsentStateHandler()` and `resolveConsent()` from `@inth/tanstack-start/server` take the `scripts`, `vendors`, `networkBlocker` and `consentCategories` you give `InthProvider`. The banner offers only the categories the site declares, and the server can now see them: pass the same `scripts` to both, and the server's banner offers the same choices as the browser's.

Without them the server does not know the site's categories. Its banner then offers every category in the policy until the page hydrates, a choice tapped before hydration is dropped, and an Accept can show the banner again on reload.
