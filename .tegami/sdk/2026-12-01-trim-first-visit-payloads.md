---
packages:
  "group:sdk": patch
---

### Trim first-visit payloads, server leaks, and duplicate startup work

- `firstPaintPayload` and `serverInitOf` moved out of `session/server.ts` so browser engine chunks no longer pull server-only first-paint code.
- `@inth/nextjs` routes `defineConsentConfig` validation through a browser conditional import (`#assert-config`), keeping `@inth/sdk/server`, policy-rule presets, and offline/testing transports out of initial client hydration chunks.
- `ServerBootData` omits default English `translations` from `boot.s` and duplicate `translations` from `boot.r` in the `<script data-inth-boot>` HTML payload, restoring them in `readConsentBoot()`.
- Contract-2 `startUp()` skips a redundant pre-`started` `recompute()`/`notify()` cycle on fresh visits with no pending `/state` fetch, and `DeferredEngineHost` yields a macrotask before React attach when the stand-in already holds the matched server snapshot and the visitor has not interacted.
