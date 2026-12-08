---
packages:
  "group:sdk": patch
---

### The `ConsentGate` button grants its category

The placeholder button reads "Enable {category} consent", but it only opened the preference dialog. Now a click records an explicit grant of that one category through the policies session, and the gated content loads. The save records that category alone. Every other category keeps its current value, and a category the visitor hasn't answered stays unanswered, so a first-visit banner stays open until they answer it.

The button still opens the preference dialog when it can't record that one grant: under an IAB TCF policy, while an external CMP owns consent, when no consent session can start, when the policy has no switch for the category or has locked it, when the category needs another answer too, such as a parent or guardian's consent, and when the save would be refused. The kernel checks that with a dry run of the same save, so nothing is recorded and `onError` doesn't fire. The button also opens the dialog after a grant that leaves the content blocked, such as when an earlier refusal of one of the category's services still stands. Under an opt-out policy without a category switch, such as California's, the button opens the dialog. Vue and Svelte gates on a service or operation `target` and Angular gates with a `vendor` open it too; a Vue or Svelte gate whose `target` is a category grants that category, and its label names it, even when `category` names another.

- React, Next.js and TanStack Start: `ConsentGate`, `ConsentGate.Button` and `useConsentGate().requestConsent`.
- Solid: `ConsentGate`, `ConsentGate.Button` and `useConsentGate().requestConsent`.
- Vue, Nuxt and Svelte: `ConsentGate`.
- Angular: `<inth-consent-gate>`. `ConsentButton` takes a new `performDefaultAction` input, and `ConsentGateHarness` adds `canEnable()` and `enable()`. `canOpenPreferences()` and `openPreferences()` remain as deprecated names for them.
- `@inth/sdk/surface-actions` exports `grantConsentGateCategory(kernel, category)`, which the adapters share. It resolves `true` when the gate for the category is open afterwards.
