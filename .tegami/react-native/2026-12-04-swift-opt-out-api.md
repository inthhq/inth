---
packages:
  "@inth/react-native": patch
---

### Swift: opt out and back in with one call

`ConsentCore` has the web SDK's opt-out commands:

- `optOut(uiSource:actionAtMs:)` exercises every opt-out right the policy offers, such as California's right to opt out of sale. It answers `.notAvailable` when the policy has none, and `.queueWriteFailed` when the device could not store the opt-out.
- `optIn(uiSource:actionAtMs:)` lifts them, completing a two-step lift in one call. It refuses with `.gpcActive` while Global Privacy Control holds a right and `.heldByAccount` when the person's account still holds one.
- `optOutState()` answers whether an opt-out is offered and held, how it is held, what locks it, which categories it switches off, and when you may ask the person to opt back in.

Before, a Swift app had to find the right link in the envelope and press each right itself. The React Native bridge does not expose these calls yet.
