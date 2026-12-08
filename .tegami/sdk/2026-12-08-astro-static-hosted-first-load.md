---
packages:
  "group:sdk": patch
---

### Defer consent engine and prerender static banner on Astro `hosted()` pages

- Extracted shared edge-safe schema-3 static banner resolution and reveal state in `@inth/sdk` so both React SPAs and `@inth/astro` share the same handshake.
- Fetched the schema-3 manifest (and fallback wording when not inlined) best-effort during `astro build` for `hosted()` sites, emitting inline `/v1/consent/init` prefetch, hidden static banner markup with minimal first-paint CSS, early-tap replay, and CSP hashes on prerendered pages.
- Deferred consent engine loading on prerendered static-banner pages and allowed consent-gated scripts (without `alwaysLoad` or `necessary` gates) to stay deferred until consent is granted or the visitor interacts, cutting Astro static mobile added transfer from `205 KB` to `29 KB`, banner visibility from `3.08 s` to `0.47 s`, and added LCP from `+1.14 s` to `+0.12 s`.
