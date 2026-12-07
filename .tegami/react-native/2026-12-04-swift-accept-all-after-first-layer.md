---
packages:
  "@inth/react-native": patch
---

### iOS: Accept all and Reject all work after the first answer

On iOS, `save(.all)` and `save(.necessary)` pressed the policy's Accept all or Reject all control. Those controls exist only while the first layer is shown, so once the person had answered, Accept all or Reject all from the app's own settings screen failed with `not-in-envelope` and changed nothing.

The Swift core now does what the Kotlin core does: it presses the control while the first layer shows it, and otherwise sets every switch the policy offers to on or off.
