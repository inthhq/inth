---
packages:
  "group:sdk": patch
---

### Skip repeat downloads of unchanged consent manifests

Server renders now check the ETag of a public runtime manifest before downloading it again. Overlapping requests on one Node.js instance can share the same read. Each render still resolves the visitor's policy separately.

SvelteKit's `loadConsent` keeps reads through `event.fetch` separate because SvelteKit can add visitor headers. Use an absolute project URL to share a public manifest across renders.

If a manifest requires revalidation and the origin cannot confirm the expired copy, the SDK falls back to hosted init. Treat policy data on the server's first paint as read-only.

The SDK still supports manifest runtime level 1. It skips integrations that require a newer runtime.
