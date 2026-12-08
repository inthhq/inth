---
packages:
  "group:sdk": patch
---

### Opt out from `PrivacyChoicesLink` when it shows the opt-out right's title

Under a US opt-out policy, `PrivacyChoicesLink` shows the opt-out right's title, such as California's "Do Not Sell or Share My Personal Information". A click on it now exercises that right in one step, as the link Inth renders on every page for the right already did: Inth records the opt-out and shows "Request honored" after the link. Before, the footer link with the same title only opened the settings.

When the link shows the settings text, "Your Privacy Choices" or the policy's wording, a click still opens the settings. Inth keeps its own link for each right on every page, because the policy requires one there.

This applies to React, Next.js, TanStack Start, Vue, Nuxt, Svelte, SvelteKit, Solid, Angular, Astro and `createPrivacyChoicesLink()` from `@inth/sdk`. A `#inth-preferences` link or a `data-inth-action="customize"` button on a script-tag page keeps its own text and still opens the settings.
