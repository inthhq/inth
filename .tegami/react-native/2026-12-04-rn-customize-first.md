---
packages:
  "@inth/react-native": patch
---

### React Native: Customize comes first on `ConsentBanner`

`ConsentBanner` now orders its buttons as the web banner, SwiftUI and Compose do: Customize on its own row, then Reject and Accept side by side at equal width. A notice puts Customize before its acknowledgement. This applies to both the snapshot first layer and the policy envelope first layer. Button looks and test IDs do not change.
