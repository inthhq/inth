---
packages:
  "group:sdk": minor
---

### Breaking: `ConsentDialogLink` is removed; use `PrivacyChoicesLink`

`ConsentDialogLink` is gone from every web SDK: React, Next.js, TanStack Start, Vue, Nuxt, Svelte, SvelteKit, Astro, and Angular's `[inthConsentDialogLink]` directive. The SDK is still a prerelease alpha, so this removal ships without a deprecation period. Imports of `ConsentDialogLink`, `@inth/react/consent-dialog-link`, `@inth/react/components/consent-dialog-link`, `@inth/vue/runtime/components/consent-dialog-link.vue` and `@inth/astro/components/consent-dialog-link.astro` now fail, and Nuxt no longer registers the component.

Render `<PrivacyChoicesLink />` in your footer instead (`<inth-privacy-choices-link />` in Angular), with no child text:

- The active policy sets its label and icon: "Your Privacy Choices", or the opt-out right's title, such as "Do Not Sell or Share My Personal Information".
- A click opens the preference center. Under an opt-out policy, the preference center carries the "Do Not Sell or Share" opt-out and its receipt. The link no longer records an opt-out on its own, as `right="opt-out"` did.
- Under an IAB TCF policy it reopens the IAB banner. Astro's link picks the IAB dialog by itself, so drop `kind="iab"`.
- Custom link text is gone. `PrivacyChoicesLink` ignores children and logs a development warning.
