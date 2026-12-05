---
packages:
  "group:sdk": patch
---

### Share `inth.config.ts` across SSR and browser in TanStack Start and SvelteKit, and warn on category mismatches

`@inth/tanstack-start` and `@inth/svelte` now export `defineConsentConfig()`, and their `consentManifest()` Vite plugins automatically alias `<root>/inth.config.{ts,mts,js,mjs}` into server and browser code (`@inth/tanstack-start/user-config` and `@inth/svelte/user-config`), mirroring `@inth/nextjs`. `resolveConsent()`, `createConsentStateHandler()`, `createConsentRoute()`, `inthHandle()`, and `InthProvider` all read the shared config so `scripts`, `vendors`, `networkBlocker`, and `consentCategories` stay in sync across SSR and hydration without duplicating declarations.

In `@inth/sdk`, `resolveFirstPaint()` and `firstPaintForRequest()` now accept `scripts`, `vendors`, and `networkBlocker` directly alongside `consentCategories`, and the policies session kernel logs a development warning when a category-only server first paint resolves with different `choicePurposes` than the browser provider. `@inth/react/server` now re-exports `declaredConsentCategories`, `@inth/vue/engine` re-exports `declaredConsentCategories` and `firstPaintPayload`, and `@inth/astro/middleware` exports `withClientDeclarations`.
