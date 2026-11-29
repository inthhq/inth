---
packages:
  "group:sdk": patch
---

### GPP: the US opt-out signal follows the policy, and `optOutCategories` is removed

- **A US visitor who refuses everything is now reported as opted out.** Under an opt-in policy shown to a US visitor, `SaleOptOut`, `SharingOptOut` and `TargetedAdvertisingOptOut` read `2` (not opted out) after the visitor refused everything. Each now reads `1` when the visitor used the opt-out right, when a GPC signal the policy honours is on, or when the visitor has not permitted a purpose the policy ties to that activity. Where the policy ties an activity to no purpose, `measurement` and `marketing` decide.
- **`optOutCategories` is removed** from `createGPP`, `mountGPP` and the `gpp` option. React's `ConsentGPP` never took it. It was already ignored on the policies session. Remove it from your code; the policy decides.
- **`tcf: false` under an IAB TCF policy publishes no section.** It published a US section that said no opt-out and no notice.
