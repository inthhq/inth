---
packages:
  "@inth/react-native": patch
---

### Android: the TCF decision survives a restart

Under a policy from `/v1/consent/init`, the Android core lost the IAB decision when the app restarted: `iabConsent` was empty, `isIabAllowed` answered `false` and the `IABTCF_*` rows lost the TC String until the visitor chose again. The core now rebuilds the decision from the `iab-tcf` record the session keeps, as the Swift core and the web do, and narrows it to the category gates open now. A refused or withdrawn category takes its TCF purposes out of the restored TC String.

The record now carries the Additional Consent string in `nativeInput`, as on the web and in Swift, in place of the choices as JSON.
