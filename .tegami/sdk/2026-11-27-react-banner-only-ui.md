---
packages:
  "group:sdk": patch
---

### React, Next.js and TanStack Start: the banner is the only consent UI

The banner already shows the choices in place when a visitor presses Customize. It now also shows the policies session's settings when a visitor comes back to their choices, so there is no separate dialog to mount or style.

- `PrivacyChoicesLink`, the trigger, a `ConsentGate` button and `openDialog()` reopen the banner in its own container with the choices open. A returning visitor who owes no choice can reopen it too.
- Under a policy that saves staged choices (the EU), settings show the categories with Reject all, Accept all and Save choices. Under one whose rights apply at once (a US state), they show the rights rows and Done.
- The banner's own Close (`consent-banner-settings-close`) and Escape leave settings: back to the first layer while a choice is still owed, else away. Focus goes back to what opened them.
- An opt-out confirmation reopens the banner in settings, as the dialog did, unless the page mounts a standalone `OptOutConfirmation`.
- `ConsentDialog` and `ConsentDialogLink` are removed. Use `PrivacyChoicesLink` in your footer.
- `ConsentDialogTrigger` is now `ConsentBannerTrigger`, and `ConsentDialogTriggerToolbar` is `ConsentBannerTriggerToolbar`. Their prop types are renamed to match.
- `ConsentBanner` takes `showPrompt={false}` for a headless prompt: the stock banner then shows only when something reopens it.
