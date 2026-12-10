---
packages:
  "@inth/react-native": patch
  "@inth/nitro-ui": patch
---

### Open optional categories after a notice banner with settings-layer objections

Updated the Swift and Kotlin policy gates so a delivered first-layer notice with a notice-or-higher floor and settings-layer objection switches delivers those objection routes, matching the web engine. The pre-JS gate on iOS and Android now reads the policy's first-layer floor and objection placement, so it opens the same gates before JavaScript starts.
