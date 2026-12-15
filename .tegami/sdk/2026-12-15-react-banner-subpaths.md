---
packages:
  "group:sdk": patch
---

### Keep form input when importing the React banner from a subpath

Pages that import `ConsentBanner` from `@inth/react/consent-banner` or `@inth/react/components/consent-banner` now keep the server-rendered banner and any text visitors enter before hydration.
