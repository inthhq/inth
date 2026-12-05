---
packages:
  "@inth/react-native": patch
---

### React Native: gate services, IAB vendors and code-declared vendors, and set the age

`useHas({ service })` and `useHas({ service, operation })` now read the native core's gate, as on the web, instead of answering `false`. `useIABVendorAllowed(vendorId, purposeId, basis?)` and `useAdTechProviderAllowed(id)` read the committed TC String and Additional Consent answers. `useCodeVendors()` lists the vendors your native install declared in code, with the ones switched off and a `save`; the snapshot carries `refusedServices`. `useSetAge()` tells the core the person's age, as web's `set.age`.
