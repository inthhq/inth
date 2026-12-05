---
packages:
  "@inth/nitro-ui": minor
---

### NitroUI: `InthProvider` chooses the native screens' presentation

`<InthProvider presentation="card">` draws the stock native first layer and notice as a card at the bottom of the screen, and `fullPage` as the full page, for every native screen the provider opens: auto-present, `presentPreferences`, and the policy-session screens. An `Info.plist` or manifest `presentation` still wins. Pass the same value to `ConsentBanner` when you draw the prompt with NitroUI.
