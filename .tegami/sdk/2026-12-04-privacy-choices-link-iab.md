---
packages:
  "group:sdk": patch
---

### PrivacyChoicesLink reopens the IAB banner in Angular and Astro

Under an IAB TCF policy, Angular's `<inth-privacy-choices-link>` used to render nothing. It now reads "Your Privacy Choices" with the opt-out icon and reopens `<inth-iab-consent-banner>` expanded, as React, Vue and Svelte already did. Astro's `PrivacyChoicesLink` now opens the IAB dialog by itself under an IAB policy, so it no longer needs `ConsentDialogLink kind="iab"` beside it. The link still renders nothing when an external consent source owns consent.

### PrivacyChoicesLink hides when settings would be empty

Under a policy that owes nothing and offers no rights, such as Japan's, `PrivacyChoicesLink` in Vue, Nuxt, Svelte, Angular and Astro rendered a link that opened nothing. It now hides in that case, as it already did in React.
