---
packages:
  "group:sdk": patch
---

### Deduplicated manifest policies, inline normalized wording, and server-only manifest mode

Schema-3 policy hashes now exclude per-territory `coverage` metadata so territories sharing the same rules produce one `policy.hash` and deduplicate to a single entry in `manifest.policies`. `initFromManifest` hydrates `policy.coverage.territory` from the matched table row.

Schema-3 manifests now carry normalized inline wording (`wording.slots`, `wording.languages`, and sparse per-region `wording.overrides`) so `createManifestTransport` and `offlinePolicyFromManifest` resolve wording in memory with zero network fetches to `/v1/consent/wording`, falling back to the route only for older manifests without inline wording.

Manifest mode is now server-only: `resolve: 'browser'`, `geoUrl`, and `inputs` are removed from `manifest()`, `createPoliciesConsentRoute` defaults to serving `'init'` only, and SSR adapters no longer ship manifest snapshots or browser manifest preloads to client bundles.
