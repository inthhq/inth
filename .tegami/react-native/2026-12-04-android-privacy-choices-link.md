---
packages:
  "@inth/react-native": patch
---

### Android: the policy decides the Privacy Choices link

Under a policies session, `PrivacyChoicesLink` now takes its title and icon from the session, as the web's `PrivacyChoicesLink` does. The right that carries the California privacy options icon names the link; otherwise the link reads the policy's `link.privacy-choices`. The CPPA icon shows in every region, as on the web. `variant` is ignored there. The link hides when settings would hold no right, switch or decision, and a tap opens Privacy settings, as before.

The opt-out confirmation already matched the web's `OptOutConfirmation`: title, status, description, when it was recorded, Done and Manage preferences.
