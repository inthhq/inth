---
packages:
  "group:sdk": patch
---

### Reopen privacy settings in React after a reload

In React apps that load the banner on demand, returning visitors can reopen privacy settings from the footer once the consent session is ready. Previously, settings could stay closed if the page skipped the initial prompt.
