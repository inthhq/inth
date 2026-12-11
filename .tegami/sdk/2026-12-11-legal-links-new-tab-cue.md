---
packages:
  "group:sdk": patch
---

### Policy links tell screen readers that they open a new tab

The Privacy Policy, Cookie Policy and Terms of Service links open in a new tab by default. Screen readers now hear "Privacy Policy (opens in a new tab)" instead of "Privacy Policy," and the link looks the same: no icon, and the comma between links stays where it was. A link you set to `target: '_self'` reads as before, with no cue.

The phrase is the `common.opensInNewTab` translation, the same one the "Consent by" tag uses. It covers the banner, the first-paint banner, the preferences dialog footer and the IAB banner in every web SDK.
