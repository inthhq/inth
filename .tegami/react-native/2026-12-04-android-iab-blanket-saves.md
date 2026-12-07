---
packages:
  "@inth/react-native": patch
---

### Android: Accept all and Reject all save a TC String under an IAB policy

Under a policy from `/v1/consent/init` with an `iab-tcf` adapter, the Android core saved Accept all and Reject all as category choices only, with no TC String, and `openIabDraft()` returned `null`. They now work as in the Swift core and on the web:

- Accept all saves the TCF signals the disclosed vendors declare, and Reject all saves a TC String with every optional signal withdrawn. Without a usable vendor list, Reject all still records the category refusals.
- `openIabDraft()`, `iabPresentation()` and `iabAcceptAllChoices()` return the draft, the disclosures and the Accept all choices.
- An IAB save leaves out the TCF purposes whose Inth category stays closed after it, such as under an opt-out, or when an operation's separate consent has expired and the save does not give it again.
- A custom IAB save under a policy without an `iab-tcf` adapter is refused with `iab-unavailable`.
