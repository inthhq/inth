---
packages:
  "group:sdk": patch
---

### Split the Next.js deferred engine's policy packs into their own step

`@inth/nextjs` now imports the deferred consent engine in three short steps (`engine-policy` -> `engine-session` -> `root-engine`), each imported from the previous step's chunk in a new macrotask.

Separating `@inth/policy-packs` (`@inth/sdk/session-policy`) and moving `session-kernel` into the final step cuts the largest single engine chunk from ~283 KB to ~187 KB so each chunk evaluates below 50 ms on 4x mobile CPUs while keeping the banner and dialog surfaces preloaded and snappy on Customize.
