---
packages:
  "group:sdk": patch
---

### The choicemark on `PrivacyChoicesLink` and the dialog trigger

`PrivacyChoicesLink` now shows the [choicemark](https://choicemark.org) before its label wherever the policy doesn't ask for California's opt-out icon. In other US states and outside the US, the link used to have no icon. California links still show the CPPA opt-out icon after the label.

`ConsentBannerTrigger` and the trigger toolbar's preferences button now draw the choicemark by default. Pass `icon="branding"` (or `triggerIcon: 'branding'` in Vue and Nuxt) to keep the Inth mark. `'fingerprint'` and `'settings'` still work where they did. Svelte and Angular triggers gain an `icon` option for this. The choicemark uses `currentColor`, so it follows your theme.
