---
packages:
  "@inth/react-native": minor
---

### React Native: `InthProvider` chooses the native screens' presentation

`<InthProvider presentation="card">` draws the stock native first layer and notice as a card at the bottom of the screen, and `fullPage` as the full page, for every native screen the provider opens: auto-present, `presentPreferences`, and the policy-session screens. It is the same `presentation` the Expo theme takes; an `Info.plist` or manifest value from the Expo theme still wins. Pass the same value to `ConsentBanner` when you draw the prompt in JavaScript.
