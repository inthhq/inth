---
packages:
  "group:sdk": minor
---

### Server-controlled "Consent by" tag

Whether the "Consent by" tag shows on stock web consent surfaces is now decided only by the Inth backend (`branding: 'none'`). Client-side options and styling hooks that hid or targeted it have been removed:

- **Removed `hideBranding` and branding tag slots:** removed `hideBranding`, `*HideBranding`, `data-hide-branding`, `OfflineTransportOptions.branding`, the branding tag theme/component slots (`tag.*`, `consentBannerTag`, `consentDialogTag`, `consentWidgetTag`, `iabConsentBannerTag`, `iabConsentDialogTag`), and the `--consent-branding-tag-*` / `--consent-tag-*` override variables across React, Vue, Svelte, Angular, Astro, Browser, Core, Schema, and UI.
- **Static hashed classes with no stable data attributes:** removed `data-testid`, `data-branding`, `data-variant`, and `data-slot` from the tag and disconnected `noStyle` from it, while keeping its styles in the static CSS modules so hash-based and nonce-based CSP stay intact.
- **Astro server-side branding:** when the server cannot know the backend's `branding`, server HTML omits the tag so white-label sites never flash it, and the browser inserts it once the snapshot resolves.
- **Headless unchanged:** headless hooks and custom UIs are untouched.
