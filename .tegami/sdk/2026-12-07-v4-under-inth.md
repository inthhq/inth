---
packages:
  "group:sdk": minor
---

### Store the v4 consent record under `inth` and drop the duplicate v3 copy

After a confirmed choice, the SDK previously wrote two consent records in both cookies and `localStorage`: the v4 record under `inth-v4` and a v3 compatibility copy under `inth`.

- The v4 record is now written directly under `inth` (or your configured `storageConfig.storageKey` / server `cookieName`). One cookie and one `localStorage` record are written instead of two.
- The compact `v=4` cookie now includes an optional `s=<subjectId>` field within the 1,024-byte cap so cross-subdomain subject adoption, `readRequestConsent()`, and `@inth/node` sign-in linking read the visitor's subject ID from `inth` with no v3 copy.
- `writeV3Projection` now defaults to `false` everywhere, including on shared cookie domains.
- Legacy v3 `inth`, `c15t`, and `privacy-consent-storage` records are still imported lazily on startup and upgraded in place once confirmed.
