---
packages:
  "@inth/react-native": patch
---

### Android: `optOutState()` carries the opt-out receipt

`ConsentCore.optOutState()` now answers the receipt fields Swift and web's `OptOutState` have: `optedOut`, `scope` (`BROWSER` for this device, `ACCOUNT` for the person's account), `source` (`CLICK`, `GPC`, `ACCOUNT` or `API`), `at` (when it was recorded), `reference` (the request id this device sent) and `rights` (`SALE`, `SHARE`, `TARGETED_ADS`). Both platforms now answer the same receipt.
