---
packages:
  "@inth/react-native": patch
---

### React Native: the prompt offers declared and integration categories, as on the web

On a category-only policy, the Swift and Kotlin cores and the contract-2 session now offer the same categories the web does: the ones in `consentCategories` plus the ones the app's integrations register. With nothing declared or registered, the prompt offers `necessary` only.

- Each integration registers the categories it reads when you create it: the `connect*` helpers in JavaScript, and the Swift and Kotlin integrations (Firebase, AdMob, Adjust, AppsFlyer, Branch, Braze, Meta, Singular, Amplitude, Mixpanel, PostHog, Sentry Replay). An app that connects PostHog and declares nothing is asked about `measurement`.
- For an SDK you gate yourself, call `registerConsentCategories` before the first prompt shows: on the consent client in JavaScript, or on the core in Swift and Kotlin.
- A debug build warns once when code reads a category that was never declared or registered. This covers `gate`, `isAllowed` and `has` on the native cores, and `useHas` and `useConsent` under contract 2.
- `createNativeConsentSession` takes `consentCategories`. Before, the contract-2 session never narrowed the prompt.
