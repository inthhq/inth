---
packages:
  "@inth/react-native": patch
---

### Android: fetch the vendor list for an IAB policy

Under an IAB TCF policy from `/v1/consent/init`, the Android core never had a Global Vendor List, so `vendorList` stayed `null`, `iabStatus()` reported the list missing, and IAB saves failed. The core now fetches the list, and the Google ATP list when the policy names providers, the way the Swift core does:

- From the policy adapter's `gvlUrl` and `additionalConsent.url`, else `https://gvl.inth.app`, scoped to the adapter's vendors.
- Cached on the device and read back on the next launch. A cached list older than `iabListMaxAgeMs` is fetched again.
- A cached list is reused only for the scope and URL it was fetched for.
- A failed fetch reports `iab-assets-unavailable` once and waits out a backoff before it asks for the same lists again. Each list keeps its own backoff.
- A decision made against a list that disclosed something else is dropped when the new list arrives: `iabConsent` reads `null` and the TC String leaves the storage bus until the person decides again.
- A Google ATP that the policy or the fetched ATP list no longer names loses its grant: `isAdTechProviderAllowed` reads `false` for it and it leaves the AC string.

`PolicyTransport` has two new methods, `fetchGvl` and `fetchAdTechProviders`. They default to `null`, so a custom transport keeps compiling and fetches nothing.
