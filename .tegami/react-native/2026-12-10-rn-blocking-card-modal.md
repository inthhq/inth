---
packages:
  "@inth/react-native": patch
---

### Render blocking bottom card in a transparent Modal to contain screen readers

When a policy blocks the app and `ConsentBanner` renders as a bottom card, `BottomCard` now wraps the scrim and card in a transparent `Modal` (`animationType="none"`, `statusBarTranslucent`, `transparent`) so both Android TalkBack and iOS VoiceOver stay contained inside the card instead of reaching controls behind the scrim. Non-blocking cards remain inline, duplicate `BackHandler` registration is skipped for the modal blocking card, and the comment in `use-modal-a11y.ts` is updated accordingly.
