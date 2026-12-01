---
packages:
  "group:sdk": patch
---

### Keep the testing transport out of production bundles

`@inth/react`, `@inth/nextjs`, `@inth/tanstack-start` and `@inth/svelte` no longer bundle the code behind `testing()` into production builds. Before, the provider imported the in-memory testing transport, the policy compiler and every stock translation, about 230 KB decoded, so it could handle a `{ type: 'testing' }` mode sent from the server. It now loads that code with `import()` only when a page uses testing mode.

`testing()` works as before in tests. In a production build, a serialized testing mode now fails when the consent session first loads, not while the provider renders.
