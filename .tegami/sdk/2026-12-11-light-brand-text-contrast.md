---
packages:
  "group:sdk": patch
---

### Readable links and outlined labels with a light brand color

A light brand color, such as `#F5C400` yellow, `#F97316` orange or `#22C55E` green, no longer turns links and outlined button labels into text that reads below 4.5:1 on a white card. Before, `#F5C400` links read at 1.64:1.

A theme that sets `colors.primary` without `colors.primaryText` now gets link and label text in the same hue, darker on a light surface and lighter on a dark one, until it reads at 4.5:1 or more. This applies in light and dark mode. A policy's light palette does the same when its `button` color is too light to read as text. Filled buttons keep the brand color and their black or white label.

A `colors.primaryText` you set still wins. A stylesheet that sets only `--inth-primary` is unchanged: set `--inth-primary-text` too when that color is light.
