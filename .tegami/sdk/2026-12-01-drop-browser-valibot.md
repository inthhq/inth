---
packages:
  "group:sdk": patch
---

### Remove Valibot from browser SDK bundles

Browser session, transport, manifest, and outbox modules now read schema-3 wire constants, helpers, and lightweight structural validators from `@inth/sdk-schema/v3-wire` instead of the Valibot barrel `@inth/sdk-schema/v3`.

This keeps Valibot (~200 KB raw source) and eager top-level schema construction out of browser bundles across every web framework adapter and script-tag build, while preserving the full Valibot schemas on `@inth/sdk-schema/v3` for server routes, build tooling, and tests.
