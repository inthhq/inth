---
packages:
  "group:sdk": patch
---

### Keep the policy's button style on actions that are not primary

When a site's theme set `consentActions.primary.mode` or `.variant`, the web SDK dropped the policy's value for that field on every action. Reject all and Accept all, which are not primary on the prompt, then fell back to the stock outlined look instead of the policy's button style.

The site's `primary` look now replaces the policy's look only on the actions the policy marks primary. Other actions keep the policy's `buttonStyle` and `emphasis`. A value you set in code for one action (`consentActions.accept`) or for every action (`consentActions.default`) still wins over the policy everywhere.
