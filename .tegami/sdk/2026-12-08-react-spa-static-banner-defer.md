---
packages:
  "group:sdk": patch
---

### Defer consent engine behind schema-3 static banner on React SPAs

- Updated `@inth/react`'s client deferred shell (`client-provider.tsx`) and `client-banner.tsx` to stay unloaded when a build-time schema-3 static banner matches `/v1/consent/init` via `__inthStaticBanner`, waking only on consent-surface interaction, consent action calls, or a `rejected` signal.
- Served consistent snapshot gates (`purpose:necessary` open, optional purposes closed), `useConsent()`, and `useHas()` while deferred, and added immediate optimistic commit for Accept/Reject taps on matched static banners so choices and plain external scripts apply immediately while `DeferredEngineHost` persists the durable record once the engine attaches.
- Allowed consent-gated optional scripts (without `alwaysLoad`, `necessary`, or `observeConsentBeforeLoad`) to stay deferred in `InthProvider` and `useScriptLoader`, while keeping `alwaysLoad`, `necessary`, `networkBlocker`, `iab`, `consentSource`, and custom `contract`/`session` eager.
- Trimmed first-load React SPA JavaScript by splitting core hooks, detaching SSR plain-script helpers and `holdScriptLoader` from the initial chunk, lazy-loading the priority-image scheduler, and stripping unused `SESSION_CSS` from static banners, cutting React SPA CookieBench first-load added transfer from `+201.0 KB` to `+32.2 KB` and added decoded body from `+672.7 KB` to `+88.8 KB`.
