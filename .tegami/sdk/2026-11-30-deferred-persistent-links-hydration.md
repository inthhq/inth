---
packages:
  "group:sdk": patch
---

### Preserve `ConsentRequiredLinks` and `PrivacyChoicesLink` across deferred SSR hydration

Deferred SSR roots (`@inth/nextjs`, `@inth/tanstack-start`, and standalone `@inth/react` `createConsentProvider` with `options.firstPaint`) now embed the projected `PrivacyChoicesLink` label and icon in `ConsentBoot` and render a matching Suspense-gated slot for `ConsentRequiredLinks` outside the deferred engine slot. Under California (US-CA) and EU policies, both links stay hydrated in place with zero React `#418` hydration errors on awaited and streamed SSR routes.
