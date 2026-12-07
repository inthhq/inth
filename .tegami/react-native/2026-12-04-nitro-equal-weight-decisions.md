---
packages:
  "@inth/nitro-ui": patch
---

### NitroUI: Reject all and Accept all look the same

`ConsentBanner` drew Accept all as the filled primary button and Reject all as a lighter secondary one. `ConsentPreferences` also gave the two buttons different styles. A louder Accept steers the person toward it, and regulators treat that as a dark pattern. Both buttons now use the same outlined style on the banner and in preferences, for contract-1 and contract-2 sessions. This matches the web SDK, the React Native components and the native screens.
