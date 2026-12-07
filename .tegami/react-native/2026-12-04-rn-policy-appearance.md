---
packages:
  "@inth/react-native": patch
---

### React Native: the stock components draw the policy's appearance

`ConsentBanner`, `ConsentDialog`, `ConsentPreferences` and the IAB drawer now draw a policy's `appearance` from the policy editor, as the web's `policy-appearance.ts` does: the palette per colour scheme, card and button corners, the button style and the emphasis. Accept, Reject and a notice's acknowledgement wear the button style; Customize stays the quiet outline; `emphasis: 'accept'` makes Reject quiet. A theme value the app set in code wins, field by field. Text on a filled button is black or white, whichever reads better.
