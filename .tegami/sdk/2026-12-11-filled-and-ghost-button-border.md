---
packages:
  "group:sdk": patch
---

### Remove the grey border from filled and ghost buttons

Filled and ghost buttons no longer draw a grey 1px border. Before, every button drew its border in `--inth-border`, so a filled button had a grey rim around its fill and a ghost button had a grey outline. The border is now transparent on these buttons. It keeps its 1px width, so filled, ghost and outlined buttons stay the same height.

A site that sets `--button-border-color` still gets that colour on every button. Outlined and lighter buttons do not change. In forced-colours mode every button still shows a border.
