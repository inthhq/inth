---
packages:
  "@inth/react-native": patch
---

### Android: the Privacy Choices link is a settings row with the icon after its title

`PrivacyChoicesLink` now draws a full-width row for your app's settings list, 56dp tall, with the CPPA icon after the title (before it in a right-to-left layout), as the web's privacy links put it. Place it in your settings list after Privacy settings, not in a bar over your content.

The stock screens no longer draw the persistent links in a card over the app when another runtime, such as React Native, hands them a session whose first layer is gone. The app's Privacy Choices row opens Privacy settings, where the links are.
