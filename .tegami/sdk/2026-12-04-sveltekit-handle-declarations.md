---
packages:
  "group:sdk": patch
---

### SvelteKit's `inthHandle` reads the scripts' categories

`inthHandle()` from `@inth/svelte/kit` takes the `scripts`, `vendors`, `networkBlocker` and `consentCategories` you give `InthProvider`, and `loadConsent` resolves the first paint with their categories. The banner offers only the categories the site declares, and the server can now see them: export your scripts from `src/lib/scripts.ts` and pass them to both, and the server's banner offers the same choices as the browser's.

Without them the server does not know the site's categories. Its banner then offers every category in the policy until the page hydrates, a choice tapped before hydration is dropped, and an Accept can show the banner again on reload.
