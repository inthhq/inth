---
packages:
  "group:sdk": patch
---

### Vue's IAB purpose details match React's

In Vue and Nuxt, an IAB purpose's details in the preference centre now read as React's do. Its examples are a plain list, without an "Examples" label. Its partners fold behind "Partners Using This Purpose", in the vendor list's order, with a legitimate interest badge and a switch for each Google ad tech provider. A feature's vendors fold the same way. A row with one partner reads "1 partner", not "1 partners". The tabs mark the open one with `data-state="active"`, as React's do, instead of `data-active-tab` on the tab list.
