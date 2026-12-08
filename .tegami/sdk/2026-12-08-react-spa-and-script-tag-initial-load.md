---
packages:
  "group:sdk": patch
---

### Fix React SPA and script-tag initial load regressions

- Migrated build-time `staticBanner` generation to Schema 3, deferred consent engine loading behind the static banner, and trimmed `inth.js` and `inth.session.js` initial payloads.
- Omitted `x-inth-version` on cross-origin browser manifest and wording `GET` requests to avoid CORS preflights.
- Propagated terminal engine-load failures from `EngineSlot` to React error boundaries, kept the SSR hydration `Suspense` boundary in `DeferredConsentShell`, and exported `@inth/sdk/session-manifest`.
