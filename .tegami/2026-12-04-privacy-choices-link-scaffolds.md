---
packages:
  "group:inth": patch
---

### Scaffold PrivacyChoicesLink in every framework

`inth init` and `inth c15t` now put `<PrivacyChoicesLink />` in the footer for Astro, Svelte, SvelteKit, Vue and Nuxt, in place of `ConsentDialogLink`, which the web SDK no longer ships. The React, Next.js and TanStack Start templates drop the "Privacy settings" text they passed to the link. The active policy sets the link's label, so the SDK ignored that text and logged a warning.
