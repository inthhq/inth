---
packages:
  "group:sdk": patch
---

### React's ConsentWidget sizes Reject all and Accept all alike

When a policy asks for equal weight, the React `ConsentWidget` now puts Reject all and Accept all in the same equal-width grid as the banner and the Vue, Svelte and Angular widgets. Before, React sized each button to its label.
