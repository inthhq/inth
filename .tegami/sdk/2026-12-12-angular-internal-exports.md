---
packages:
  "group:sdk": patch
---

### Stop exporting Angular internals

`@inth/angular` no longer exports the stock stylesheet lists (`PARTS_SHEETS`, `CONSENT_GATE_SHEETS`, `TRIGGER_SHEETS`) or the dialog prefetch helpers (`warmDialog`, `holdIdleDialogWarming`, `registerDialogWarmer`). `@inth/angular/consent-widget` no longer exports `ConsentWidgetRoot` or `WIDGET_SHEETS`, and `@inth/angular/iab` no longer exports `IAB_CONSENT_FOLDING_BODY`, `IAB_DIALOG_SHEETS` or `IAB_FIRST_PAINT_SHEETS`. The stock components use them internally, and they were never documented. `<inth-opt-out-confirmation>` drops its undocumented `embedded` input.
