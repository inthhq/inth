---
packages:
  "group:sdk": patch
---

### Render Solid consent UI on the server and hydrate it without mismatches

`@inth/solid` no longer writes signals while it renders on the server, so Solid 2 no longer prints `SERVER_WRITE` warnings for `InthProvider` and `ConsentBanner`.

Hydration now keeps the server's markup:

- `Dialog.Root`, `useNetworkBlocker`, `useIframeBlocker` and `usePersistence` no longer shift the hydration IDs of the components after them. Before, those components came back detached and did not respond.
- On a phone, a banner rendered with a server first paint hydrates in the desktop layout the server sent. It switches to the phone layout once hydration finishes. `useReducedMotion` works the same way.

After a choice, the banner no longer renders twice for one change.

SolidStart is still not a supported setup.

Import `toSolidFirstPaint` and its result type `SolidFirstPaint` from `@inth/solid/server` to pass the same consent state to both renders. The floating trigger is available from `@inth/solid/consent-banner-trigger` and its original `@inth/solid/panel-trigger` path. Solid 2 requires Node.js 22.12 or later.
