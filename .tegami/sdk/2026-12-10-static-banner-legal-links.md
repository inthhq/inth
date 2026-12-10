---
packages:
  "group:sdk": patch
---

### Show the policy links in the Vue and Svelte first-paint banner

The banner that `@inth/vue/vite` and `@inth/svelte/vite` build into `index.html` now shows the same policy links as the banner the app mounts: Privacy Policy and Cookie Policy on a Card or Drawer, and Privacy Policy on a Banner or Pill. Before, the links appeared only once the app loaded, so the text reflowed and the banner grew.

The build reads the link URLs from your project's consent settings. Links you pass only in app code, through the `legalLinks` option, still appear once the app mounts.
