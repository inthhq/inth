---
packages:
  "group:mobile": patch
---

### Keep explicit IAB objections when an iOS app restarts

On iOS, reopening privacy settings after a restart now preserves which purposes and vendors the person explicitly objected to in a saved IAB decision. This also applies to React Native and NitroUI apps using the Swift core. Existing TC strings continue to enforce the same permissions.
