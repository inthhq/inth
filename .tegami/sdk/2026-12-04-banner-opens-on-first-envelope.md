---
packages:
  "group:sdk": patch
---

### Every web SDK opens the banner on the same envelope

When the browser sends Global Privacy Control, the session writes the signal back right after it starts, which gives the envelope a new view revision. React, Vue and Svelte opened the banner on the first envelope. Angular, Astro and the browser SDK attach their banner later and opened it on the second, so the banner's `data-prompt` hash differed, and an early tap on an Astro server-rendered banner no longer matched it. The session now keeps the envelope its first layer was first due on (`firstDueEnvelope`), and the banner opens on it in every SDK.
