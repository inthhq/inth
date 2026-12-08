---
packages:
  "group:sdk": patch
---

### Add build-time static banners and interaction-deferred boot shells for Vue and Svelte SPAs

- Added a shared framework-agnostic build-time static banner renderer (`@inth/sdk/ui/utils/static-banner`), static-banner boot helpers (`@inth/sdk/runtime/deferred-boot`), and framework static-banner hooks in `createConsentManifestPlugin`.
- Enabled `staticBanner` by default in `@inth/vue/vite` and `@inth/svelte/vite` for hosted SPAs (with `staticBanner: false` opt-out, automatically skipped for `manifest()` and SvelteKit SSR builds), injecting the hidden choice banner, minimal container CSS, early-tap capture script, and schema-3 reveal script into `index.html`.
- Added interaction-deferred client boot shells (`deferred-install-plugin` in `@inth/vue`, `deferred-spa-provider` and `deferred-prompt` in `@inth/svelte`) so `session-core` and banner chunks stay out of first-load JS until consent interaction, API call, or policy/stored-choice mismatch, with immediate optimistic commit, early plain-script start, and reload persistence for accept/reject taps.
- Fixed Svelte SPA CLS (`0.003–0.006` → `0.000`) by inlining banner sheets with `data-inth-styles` and keeping pending banner roots out of document flow in `PENDING_CSS`.
