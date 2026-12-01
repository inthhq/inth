---
packages:
  "group:sdk": patch
---

### The consent banner goes as soon as the visitor chooses

After Accept, Reject, Save or Close, the banner used to slide or fade out for about 160ms before it left the page. It now goes on the same frame the choice is recorded, in every framework and the script tag. The entrance and the preferences opening in place still animate.

- The banner root keeps `data-state`, but it is always `open`. A rule on `[data-state='closed']` for the banner no longer matches.
- `--consent-banner-animation-timing` no longer has an effect: there is no exit to ease.
- `disableAnimation` and `prefers-reduced-motion` work as before for the entrance and the dialog.
