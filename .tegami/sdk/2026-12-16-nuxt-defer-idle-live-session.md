---
packages:
  "group:sdk": patch
---

### Defer live consent session creation on untouched Nuxt pages

`@inth/nuxt` now attaches `serverInitOf(paint)` to per-request server first-paint payloads, opts Vue's manifest contract into `deferOnCleanFirstPaint`, and awaits the runtime's own initial `init` instead of calling `init()` a second time. Untouched eligible pages resolve policy without downloading `session-core`, while first-layer Accept/Reject taps apply synchronously through `commitDeferredFirstPaintTap` and wake the live session in the background to persist the choice, and Customize/toggle/Save actions stage locally until the waking session attaches.
