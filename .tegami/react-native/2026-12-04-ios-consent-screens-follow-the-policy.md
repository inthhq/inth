---
packages:
  "@inth/react-native": patch
  "@inth/nitro-ui": patch
---

### iOS: the stock consent screens draw what the policy sends

On iOS the stock consent screens had two ways to draw: one built from the policy the backend sends, and an older one built on the device. The older one is gone. The first layer and Privacy settings now always show the controls, wording and layout your Inth policy sends, as on Android.

Under an IAB TCF policy, the stock screens show the policy's categories and switches. They no longer draw the device-built TCF pages: the partner list, per-purpose legitimate interest switches and vendor detail. Apps that draw their own TCF screens from `iab` in the snapshot are unaffected.

E2E selectors on iOS: `inth.first-layer.accept-all`, `inth.first-layer.reject-all`, `inth.notice.acknowledge`, `inth.notice.settings`, `inth.prefs.category.<category>.switch`, `inth.prefs.accept-all` and `inth.prefs.reject-all` keep working. The selectors of the removed TCF pages (`inth.iab.*` and the IAB first-layer summary, description and partner count), the discard prompt and the `.locked` and `.restricted` category markers now exist on Android only.
