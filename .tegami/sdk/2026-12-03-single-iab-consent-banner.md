---
packages:
  "group:sdk": patch
---

### Breaking: one folding `IABConsentBanner` across all web SDKs

`IABConsentDialog` has been merged into `IABConsentBanner` across every web SDK (`@inth/react`, `@inth/nextjs`, `@inth/tanstack-start`, `@inth/vue`, `@inth/nuxt`, `@inth/svelte`, `@inth/angular`, `@inth/astro`, and `@inth/sdk`). Apps now mount one IAB component, matching the unified `<ConsentBanner />`.

Clicking Customize, clicking the partners link, or reopening preferences (`activeUI === 'dialog'`) unfolds the TCF 2.4 preference center in place with full disclosures (purposes, stacks, special features, essential/special purposes, informational features with standard TCF text, custom/non-IAB vendors, Google Ad Tech Providers, legitimate interest controls, partner jump-to-vendor filtering, and storage notices). The expanded tabs body loads lazily off the critical path.

**What to change**

| Removed | Use instead |
| --- | --- |
| `IABConsentDialog` from `@inth/react/iab`, `@inth/svelte`, `@inth/angular/iab`, `@inth/astro/components` | `<IABConsentBanner />` (`<inth-iab-consent-banner>` in Angular) alone |
| `IabConsentDialog` / `LazyIabConsentDialog` and `./runtime/components/iab-consent-dialog.vue` from `@inth/vue` and `@inth/nuxt` | `<IabConsentBanner />` alone |
| `IABConsentDialogHarness` from `@inth/angular/testing` | `IABConsentBannerHarness` (now covers expanding, tab switching, toggles, saving, and reopened close) |
| `@inth/astro/components/iab-consent-dialog.astro`, `@inth/astro/islands/iab-dialog-surface.*`, `@inth/astro/ui/{react,svelte,vue}`, `registerDialogAdapter`, `registerDialogSurface`, `registerDialogStyles` | `@inth/astro/components/iab-consent-banner.astro` alone (native DOM folding, zero framework islands) |

**Bug fixes**

- Fixed Next.js deferred roots leaving the IAB banner blank when `InthProvider` mounts before `@inth/react/iab` evaluates by forwarding the session kernel bridge through `createStandInKernel` and treating `iab-tcf` policies as needing the engine at load.
