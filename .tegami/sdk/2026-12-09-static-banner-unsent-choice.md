---
packages:
  "group:sdk": patch
---

### Keep a static-banner choice made just before a reload

On a Vue, Svelte, React or Astro site with the build-time static banner, a visitor who tapped Accept or Reject and reloaded within about two seconds could get the banner back with no choice saved. This happened mostly on slow phones. The choice was still in storage, waiting to be saved, but the static banner didn't check there. Now it does: the banner steps aside and the consent engine loads at once and applies the choice. Rebuild your site to pick up the change, because the check runs in the inline script the build writes into your HTML.
