---
packages:
  "@inth/react-native": patch
---

### Swift: `optOutState()` carries the opt-out receipt

On the policies session, `ConsentCore.optOutState()` now answers the receipt fields web's `OptOutState` has: `scope` (this device or the person's account), `source` (`click`, `gpc`, `account` or `api`), `at` (when it was recorded), `reference` (the request id this device sent) and `rights` (`sale`, `share`, `targetedAds`). An app can show when an opt-out was recorded and what it covers.
