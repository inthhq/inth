---
packages:
  "@inth/nitro-ui": patch
---

### NitroUI: IAB TCF policies open the native IAB screens

Under an IAB TCF policy, `ConsentBanner` drew the category banner and saved Accept all or Reject all without showing a vendor, a purpose or Google's ad tech providers. It now draws nothing and opens the native IAB banner, the same folding banner the SwiftUI and Compose screens show, which lists every vendor and ad tech provider before a save. `ConsentDialog` opens the native IAB settings and closes itself, and `ConsentPreferences` draws nothing.

They open the native screens with the `privacyPolicyUrl` passed to `<InthProvider>`. When the provider presents by itself (`autoPresent`), the banner leaves the prompt to it. A build without the stock screens, or a provider without a URL, logs a development warning; draw your own TCF screen with the headless IAB hooks.
