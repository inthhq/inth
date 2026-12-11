---
packages:
  "group:sdk": patch
---

### Close the opt-out confirmation when visitors choose Done or Preferences

In React and Solid, Done now calls `onClose` just like Escape. Preferences opens settings and asks your app to close the confirmation. React and Solid call `onClose`, Svelte calls `onclose`, Vue emits `close`, and Angular emits `openChange` with `false` for a controlled confirmation.

If you control `open`, set it to `false` in the handler. Closing the confirmation leaves the recorded opt-out in place.
