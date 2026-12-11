---
packages:
  "group:sdk": patch
---

### Paint the Vue and Svelte static banner in the policy's appearance

The banner that `consentManifest()` puts in a Vue or Svelte app's `index.html` now uses the policy's `appearance` on first paint: its button style and emphasis, its light and dark colours, and its radii. Before, it painted in the stock style and changed when the app loaded.

A `theme` you set in your app's code, such as `theme.consentActions`, still applies when the app loads, because the build does not run your app's code.
