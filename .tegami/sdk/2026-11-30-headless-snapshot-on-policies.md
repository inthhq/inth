---
packages:
  "group:sdk": patch
---

### `createConsentRuntime`: what a page that draws its own UI reads from the snapshot

A site that reaches a hosted backend through `createConsentRuntime` now runs on the policies session. `snapshot.resolution` and `snapshot.policyRule` are filled from the session's policy, so `resolveConsentPresentation({ policy: snapshot.policyRule, surface })` keeps working. A few fields read differently than before:

- **`policyRule.prompt` follows the visitor.** It is the first layer the session shows this visitor now: `choice`, `notice` or `none`. After the visitor answers it reads `none`. Before, it stayed the rule's prompt.
- **`policyRule.actions` are the first layer's buttons.** Under a notice, as in California, `customize` is offered beside `dismiss`. Under a choice, `customize` is required beside `accept` and `reject`.
- **`policyRule.id` and `resolution.policyId` are the policy's hash.** `resolution.matchedBy` says how specific the visitor's place is (`region`, `country` or `default`), not which rule matched.
- **No equivalent on the policies session:** `resolution.fingerprints.choice` and `.notice` are empty strings, `policyRule.copyRevision` is `null`, `surface` and `i18n` are absent, and `validity` and `proof` keep their default values. Don't build on them.

`testing()`, `offline()`, `manifest()` and a transport of your own behave as before.
