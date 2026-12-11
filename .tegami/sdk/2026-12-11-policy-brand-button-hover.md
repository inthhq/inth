---
packages:
  "group:sdk": patch
---

### Keep filled buttons on brand when hovered

When a policy sets its own button colour (`light.button` or `dark.button`), filled buttons now hover to that colour mixed 10% toward black. Before, they turned the stock blue (`#1D4ED8` in light mode, `#2557C7` in dark mode). A `--inth-primary-hover` custom property or a `colors.primaryHover` theme token set by the site still wins, and pages without a policy palette keep the stock hover colours.
