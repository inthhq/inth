---
packages:
  "group:sdk": patch
---

### `createConsentRuntime`: what a page that draws its own UI reads from the snapshot

`createConsentRuntime` with a `projectUrl` and no `mode`, or with a `contract`, now runs on the policies session, which reads the backend's answers. `snapshot.resolution` and `snapshot.policyRule` are filled from the session's policy, so `resolveConsentPresentation({ policy: snapshot.policyRule, surface })` keeps working. A few fields read differently than before:

- **`policyRule.prompt` follows the visitor.** It is the first layer the session shows this visitor now: `choice`, `notice` or `none`. After the visitor answers it reads `none`. Before, it stayed the rule's prompt.
- **`policyRule.actions` are the first layer's buttons.** Under a notice, as in California, `customize` is offered beside `dismiss`. Under a choice, `customize` is required beside `accept` and `reject`.
- **`policyRule.id` and `resolution.policyId` are the policy's hash.** `resolution.matchedBy` says how specific the visitor's place is (`region`, `country` or `default`), not which rule matched.
- **No equivalent on the policies session:** `resolution.fingerprints.choice` and `.notice` are empty strings, `policyRule.copyRevision` is `null`, `surface` and `i18n` are absent, and `validity` and `proof` keep their default values. Don't build on them.

With a `mode` (`testing()`, `offline()`, `manifest()`, `hosted()` or a transport of your own) the runtime behaves as before. On the policies session there is no development warning for a script whose vendor nothing declares.
