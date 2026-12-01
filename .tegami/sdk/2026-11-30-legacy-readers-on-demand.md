---
packages:
  "group:sdk": patch
---

### The legacy record readers load only when a legacy record is stored

The consent engine no longer ships the readers for v3 and c15t stored records (about 31 KB) in its first load. It loads them as a separate chunk when a cookie or localStorage entry under one of their names is stored, and applies those records before the session starts, as before. A first visit never downloads them.

A returning visitor whose only legacy record is the v3 copy this SDK wrote after their choice doesn't load them either: the session restores its own record. A visitor with any other legacy record, such as a c15t cookie, waits for the chunk before the engine sends `/init`.

The SDK still writes that v3 copy in the same step as its own record. A session created directly with `createConsentSession` from `@inth/sdk/session` still includes the readers.
