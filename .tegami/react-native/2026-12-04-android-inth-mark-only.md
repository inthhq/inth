---
packages:
  "@inth/react-native": patch
---

### Android: the consent screens draw only the Inth mark

The "Consent by" tag and the stock identity above the headline draw the Inth mark under every backend `branding` value except `none`, which hides the tag. `branding: c15t` no longer draws the c15t mark or name. Under `none`, an app that sets no brand mark and has no launcher icon gets no logo above the headline, rather than the Inth mark. `ConsentTheme.Branding.C15t` is deprecated and has no effect.
