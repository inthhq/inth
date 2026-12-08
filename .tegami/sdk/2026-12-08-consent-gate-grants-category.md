---
packages:
  "group:sdk": patch
---

### The `ConsentGate` button grants its category

Clicking "Enable {category} consent" now grants that one category and loads the gated content. Other categories keep their current values. The button still opens the preference dialog when a single grant isn't possible, such as under IAB TCF or an opt-out policy.

`@inth/sdk/surface-actions` exports `grantConsentGateCategory(kernel, category)`. Angular's `ConsentButton` takes a `performDefaultAction` input, and `ConsentGateHarness` adds `canEnable()` and `enable()`.
