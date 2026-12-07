---
packages:
  "@inth/react-native": patch
---

### React Native: `ConsentBanner` leaves without an exit animation

After Accept, Reject, Save or Close, `ConsentBanner` now goes on the render that records the choice, as the web banner does. It used to fade and slide out for 200 ms. The entry animation stays, and reduced motion still collapses it. `ConsentPreferences` keeps its exit.
