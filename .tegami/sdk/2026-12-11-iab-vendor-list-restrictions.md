---
packages:
  "group:sdk": patch
---

### Respect publisher restrictions in the IAB vendor list

Angular and Svelte now hide the consent switch when a vendor has no consent purposes left. Visitors can still object to processing based on legitimate interest.

Angular also ignores leading and trailing spaces when searching IAB vendors, custom vendors and Google ad tech providers. A search containing only spaces shows the full list.
