---
packages:
  "@inth/react-native": patch
---

### iOS: GPP under a policy session matches the web

Under a policy from `/v1/consent/init`, the Swift core's GPP string differed from the web's. It now matches the web and the Android core:

- With no `gpp` options from the app, no GPP string and no `IABGPP_*` row is written. Before, an `iab-gpp` policy alone turned GPP on.
- Under an IAB TCF policy with `tcf: false`, no section is written. Before, a US visitor got a US section.
- `SaleOptOut`, `SharingOptOut` and `TargetedAdvertisingOptOut` are also `1` when a purpose the policy ties to that activity is not permitted, such as refused or expired marketing. With `mspaMode: .serviceProvider` they stay `0`.
- `tcf`, `mspaMode`, `usApproach` and `usFallback` come from the app's `GPPOptions`, never from the policy's `iab-gpp` adapter. `GPPOptions` gains `usApproach` and `usFallback`.
- A country override that names another country no longer keeps the original territory's region.
