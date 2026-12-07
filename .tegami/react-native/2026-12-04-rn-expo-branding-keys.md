---
packages:
  "@inth/react-native": minor
---

### Expo plugin: `theme.branding` is refused

The Inth backend decides the "Consent by" tag, as on the web, and the native screens no longer read the provider keys. The Expo plugin now fails the prebuild when `theme` sets `branding`, with a message to remove it and use `theme.brand` for your app's name and mark. It no longer writes `branding`, `brandingProvider`, `brandingName` or `brandingMark` (Android `BRANDING`, `BRANDING_PROVIDER`, `BRANDING_NAME`, `BRANDING_MARK`) and clears the ones an older plugin wrote.
