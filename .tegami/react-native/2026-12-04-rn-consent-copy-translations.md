---
packages:
  "@inth/react-native": patch
---

### React Native: the stock components read every word from the translations bundle

The stock components' copy model carried seven English strings with no translation source (the signal status, the notice at collection, a recorded right, lifting a right and its confirmation, and the stale-choice note). No component drew them: under contract 2 those labels come from the policy's own wording. They are gone, and every string the components draw now comes from the served translations, with English only as a fallback. The × that folds the banner's settings, and the IAB preference centre's ×, now read `common.close`.
