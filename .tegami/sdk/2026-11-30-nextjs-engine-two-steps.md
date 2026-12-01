---
packages:
  "group:sdk": patch
---

### Next.js: the consent engine loads in two steps

In `@inth/nextjs`, the browser now imports the consent engine in two steps, each run in its own task: the session runtime, then the React side. Before, every engine module ran in one long task when the engine's chunks arrived.

The second step's chunks load once the first step has run, so on a slow link the engine attaches later. Consent, the banner and a banner Accept or Reject do not wait for it. The engine preload for a returning visitor fetches both steps' chunks at once.
