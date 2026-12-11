---
packages:
  "group:sdk": patch
---

### Keep the primary button hover on brand when a theme sets only `primary`

A theme that set `colors.primary` (or `dark.primary`, or `--inth-primary` in CSS) without a hover colour turned filled primary buttons stock blue on hover. With a light brand colour such as `#F5C400`, the black label on that blue fell to 3.13:1 contrast.

The hover colour now follows `primary`: it is `primary` with 10% black mixed in, so `#B4441F` hovers to `#A23D1C` and `#F5C400` to about `#DCB000`. Dark mode derives its hover from `dark.primary` when you set one. A `primaryHover` or `--inth-primary-hover` you set still wins.

The stock theme's hover is now derived the same way in the stylesheet. Without a theme, the light hover shifts from `#1D4ED8` to about `#2159D4` and the dark hover from `#2557C7` to about `#2A5CC9`. White labels stay above 6:1 on both.
