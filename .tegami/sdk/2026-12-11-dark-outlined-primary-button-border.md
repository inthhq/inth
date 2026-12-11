---
packages:
  "group:sdk": patch
---

### Outlined primary buttons use one blue in dark mode

In dark mode, an outlined primary button, such as Customize, drew its border in the darker primary blue and its label in the lighter primary text blue. The border now uses the label colour, so both read as one blue with 8.97:1 contrast on the default dark surface. Light mode does not change. If you set `--button-primary-text` or `--inth-primary-text`, the border follows it.
