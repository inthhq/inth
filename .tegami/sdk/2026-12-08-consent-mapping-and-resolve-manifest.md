---
packages:
  "group:sdk": patch
---

### Export `resolveManifest`, add `consentSignalDefaults`, and support HubSpot `consentMapping`

- Exported `@inth/integrations/resolve-manifest` (`resolveManifest`, `getCompiledManifest`, and manifest types) and added `consentSignalDefaults` to `gtag()` and `googleTagManager()`.
- Added `consentMapping` to `hubspot()` so callers can trim unused categories (such as `functionality`) from HubSpot consent signaling and category-only preference panels.
- Updated the c15t migration guide and Astro docs with regional policy publishing steps, `consentMapping` / `consentSignalDefaults` / `resolveManifest` guidance, and static Astro `hosted()` requirements.
