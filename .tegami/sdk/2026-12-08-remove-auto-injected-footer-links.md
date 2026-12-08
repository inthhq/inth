---
packages:
  "group:sdk": patch
---

### Stop auto-injecting floating footer links onto pages

The web SDKs (`@inth/sdk`, `@inth/react`, `@inth/nextjs`, `@inth/tanstack-start`, `@inth/vue`, `@inth/nuxt`, `@inth/svelte`, `@inth/solid`, `@inth/angular`, and `@inth/astro`) no longer inject a fixed `<nav data-testid="consent-persistent-links">` bar onto the page. Sites control their own footer links using `PrivacyChoicesLink`, `createPrivacyChoicesLink()`, `#inth-preferences`, or `openDialog()`.
