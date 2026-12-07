---
packages:
  "@inth/react-native": patch
---

### Swift: the Privacy Choices link is a settings row with the icon after its title

`PrivacyChoicesLink` now reads as a row in the app's settings list: the whole row is tappable, and the CPPA opt-out icon follows the title (it comes first in a right-to-left language). The stock screens no longer draw the persistent links in a card over the app once the first layer is gone. Put `PrivacyChoicesLink` in your settings, where it opens Privacy settings and the rights in them.
