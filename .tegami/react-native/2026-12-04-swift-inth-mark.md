---
packages:
  "@inth/react-native": patch
---

### Swift: the consent screens draw only the Inth mark

The SwiftUI screens no longer carry the c15t mark. The "Consent by" pill and the stock identity above the title draw the Inth mark under every `branding` value the backend sends, `c15t` included. `none` still hides the pill, and the page then shows no logo above the title unless the app sets a brand mark or has an icon. `ConsentTheme.Branding` has one case, `inth`, and `ConsentBranding.isC15t` is removed.
