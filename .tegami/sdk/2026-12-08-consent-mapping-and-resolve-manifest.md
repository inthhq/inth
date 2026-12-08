---
packages:
  "group:sdk": patch
---

### Export `resolveManifest`, add `consentSignalDefaults` and HubSpot `consentMapping`

- `@inth/integrations/resolve-manifest` exports `resolveManifest` and `getCompiledManifest`.
- `gtag()` and `googleTagManager()` take `consentSignalDefaults`.
- `hubspot()` takes `consentMapping`, to drop unused categories such as `functionality`.
