---
packages:
  "@inth/react-native": patch
  "@inth/nitro-ui": patch
---

### Add bottom clearance for the "Consent by" pill on Android settings lists

Both `Preferences` and `EnvelopePreferences` `LazyColumn`s in `inth-consent-ui` now add `ConsentTagRoom` to their bottom `contentPadding` whenever `brandingProvider(LocalBranding.current) != null`, matching the first layer and notice screens so the end of the settings list scrolls clear of the floating "Consent by" pill and its 48dp hit area (while adding no extra padding when branding is `none`).
