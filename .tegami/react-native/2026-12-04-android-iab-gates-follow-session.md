---
packages:
  "@inth/react-native": patch
---

### Android: IAB vendor checks follow the policy's gates

Under a policy from `/v1/consent/init`, `isIabAllowed` and `isAdTechProviderAllowed` on Android used to read the TC String alone. A vendor stayed allowed after the visitor's marketing grant was refused, had expired or was withdrawn by an opt-out, as long as the TC String still said yes. They now also check the session gate of the Inth category each TCF purpose maps to, as the Swift core does:

- `isIabAllowed` with consent as the legal basis needs that category's gate open: purpose 1 necessary, 2 to 4 marketing, 5 and 6 experience, 7 to 9 measurement, 10 and 11 functionality.
- `isAdTechProviderAllowed` needs the gates of purposes 1, 3 and 4 open.
- Both answer `false` before the policy resolves, after it fails, and under a policy without an `iab-tcf` adapter.
