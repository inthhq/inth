---
packages:
  "group:sdk": patch
---

### The opt-out confirmation always covers the banner

The opt-out confirmation's backdrop shared the banner's z-index, so whichever mounted last showed on top. In Vue and Nuxt the confirmation mounts first, so the banner stayed bright and clickable above the confirmation's backdrop. The backdrop now sits above the banner in every web SDK, and the confirmation above its backdrop. If you set `--opt-out-confirmation-z-index` or `--opt-out-confirmation-overlay-z-index` yourself, nothing changes for you.
