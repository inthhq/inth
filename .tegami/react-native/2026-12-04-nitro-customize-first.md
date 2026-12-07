---
packages:
  "@inth/nitro-ui": patch
---

### NitroUI: Customize leads the consent banner

`ConsentBanner` now draws Customize first, in the accent, then Reject all and Accept all as one equal pair, as the web banner, the React Native components and the native screens do. A notice puts Customize before its acknowledgement.

Before, a banner for a contract-1 policy showed Customize only when the app passed `onCustomize`, so the banner's own preferences dialog could not be opened. It now always shows Customize; without `onCustomize` it opens the built-in dialog.
