---
packages:
  "@inth/react-native": patch
---

### Android: the IAB first layer folds into the preference center

Under an IAB TCF policy, the Compose first layer now works like the web's one folding `IABConsentBanner`. Customize, the partners link and reopened preferences unfold the preference center in place. A `sheet` or `prompt` first layer grows into it inside the same card, over the same dimmed app, and Back folds it again. The `page` first layer unfolds downward instead of pushing a separate screen. Large text and wide windows keep the page, as before.

Other policies still open Privacy settings as their own screen.
