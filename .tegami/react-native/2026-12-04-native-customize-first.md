---
packages:
  "@inth/react-native": patch
---

### React Native: the native first layer puts Customize first

The native consent screens (SwiftUI) now order the first layer's buttons as the web banner does: Customize on its own, then Reject All and Accept All together. Reject All and Accept All keep one style and equal width. This covers category and IAB TCF policies alike.

The notice card puts Privacy settings before the acknowledge button, as the web notice puts Customize before its dismiss button.

Privacy Settings keeps Reject All and Accept All first and Save after them.
