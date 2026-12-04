---
packages:
  "group:sdk": patch
---

### SvelteKit banner taps during hydration are kept

A server-rendered Svelte banner stopped its early-tap script as soon as it hydrated. Until the consent session started, its buttons could not record a choice, so an Accept or Reject tapped in that window did nothing and the banner stayed. On a slow phone that window lasts seconds. The script now keeps taking taps until the session can record them, and the session replays the last one.
