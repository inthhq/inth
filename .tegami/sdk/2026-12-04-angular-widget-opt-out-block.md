---
packages:
  "group:sdk": patch
---

### Angular's consent widget shows the "Do Not Sell or Share" block again

Under an opt-out policy, `<inth-consent-widget>` once more starts with the sale-and-sharing block, as React's `ConsentWidget` does. Before an opt-out it has an `Opt out` button. Once one is held it shows the status, the receipt, and an `Opt back in…` link unless Global Privacy Control holds the opt-out. Since the move to the policies session, the widget had shown only the "Your Privacy Choices" link. The `consentWidgetOptOut` and `consentWidgetOptOutStatus` theme slots apply to the block again.
