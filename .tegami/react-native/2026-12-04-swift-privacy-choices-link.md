---
packages:
  "@inth/react-native": patch
---

### Swift: the Privacy Choices link and the opt-out confirmation

`InthConsentUI` has the web SDK's `PrivacyChoicesLink` and `OptOutConfirmation`:

- `PrivacyChoicesLink()` takes its title and icon from the policies session. The right with the California privacy options icon names it and shows the CPPA icon; otherwise it reads the policy's `link.privacy-choices`. A tap opens Privacy settings. It hides when settings would hold no right, switch or decision.
- `ConsentPrompt.optOut()` and `ConsentPresenter.optOut()` record the opt-out, close settings, and show a confirmation: the title, "Opt-out request honored", where the opt-out holds, when it was recorded, its reference, Done and Manage preferences. Without a right to opt out of, they open settings instead.

Before, an iOS app had neither, so it could not show a person that their opt-out was recorded.
