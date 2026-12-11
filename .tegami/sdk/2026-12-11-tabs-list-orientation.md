---
packages:
  "group:sdk": patch
---

### Follow the tab list's orientation for keyboard navigation

In React, Solid and Svelte, vertical tab lists use the up and down arrows. Horizontal lists use left and right. `Tabs.List` now overrides `Tabs.Root` for keyboard navigation as well as `aria-orientation`.
