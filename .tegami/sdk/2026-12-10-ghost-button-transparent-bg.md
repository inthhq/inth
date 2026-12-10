---
packages:
  "group:sdk": patch
---

### Remove browser default button fill from ghost buttons

Ghost buttons (`data-mode="ghost"`) now explicitly set `background-color: transparent` at rest for primary, neutral, and secondary variants so browsers no longer paint their default grey `<button>` fill behind ghost labels in light or dark mode.
