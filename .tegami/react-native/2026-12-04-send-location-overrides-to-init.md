---
packages:
  "@inth/react-native": patch
---

### React Native: country and region overrides now choose the policy

The Swift and Kotlin cores stored a `country` or `region` override but never sent it to `/v1/consent/init`, so the backend resolved the policy from the device's network location. Both cores now send the overrides as the `country` and `region` query parameters, and a changed territory fetches `/init` again, as a changed language already did. A territory and a language changed together fetch once.
