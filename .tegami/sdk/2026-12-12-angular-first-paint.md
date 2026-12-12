---
packages:
  "group:sdk": patch
---

### Show the Angular banner before the app loads

A client-rendered Angular CLI app can now show the consent banner before its bundle has loaded. Run `addFirstPaint()` from `@inth/angular/first-paint` after `ng build`. It adds the early `/v1/consent/init` request and the stock banner to the built `index.html`, and `<inth-consent-banner>` takes over when the app starts, keeping any click made on the static banner.
