---
packages:
  "@inth/react-native": patch
---

### Android: keep an IAB decision only as long as the policy allows

On the policy session, the Android core now reads the policy's maximum consent age (`consentMax`), as Swift does. The IAB screens state that number of days, and a committed TC String expires at the same deadline as the policy's grants. Before, the screens showed no storage period and the decision stayed valid for 390 days whatever the policy said.
