---
packages:
  "group:sdk": patch
---

### Round the "Consent by" tag to match the buttons

The "Consent by" tag above the consent card, banner and drawer now takes its corners from the button radius, up to a full pill. With `buttonRadius: 16` or Full, or a theme `--inth-radius-md` above 13px, the tag used to keep 8px corners beside pill buttons. It now becomes a pill too.

At the stock 10px button radius, the tag's corners move from 8px to 10px to match the buttons. Rows in the preferences dialog and the IAB dialog keep their 8px cap.
