---
packages:
  "@inth/nitro-ui": patch
---

### NitroUI: the banner shows the "Consent by" tag

`ConsentBanner` now carries the "Consent by" tag, a pill floating above the card, as the React Native components and the native screens do. It credits Inth for every backend `branding` value, `c15t` included, and shows no tag for `none`: the mobile SDKs draw no c15t mark. Pressing it calls `onOpenUrl` with inth.com.
