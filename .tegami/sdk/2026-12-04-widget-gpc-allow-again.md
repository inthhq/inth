---
packages:
  "group:sdk": patch
---

### The widget says why "Allow again" is off while GPC is on

While the browser sends Global Privacy Control, the consent widget in Vue, Nuxt, Svelte and Angular now shows "Allow again" as disabled and says why beside it: "Your browser's Global Privacy Control signal is on, so this stays off." Before, the button looked live and a click did nothing. React already worked this way.
