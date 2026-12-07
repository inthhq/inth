---
packages:
  "@inth/react-native": patch
---

### Android: only the backend decides the "Consent by" tag

As on the web since the tag was locked to server branding, the Compose consent screens now draw the "Consent by" tag from the backend's `branding` alone. `branding: 'none'` hides it, `c15t` shows the c15t mark, and anything else shows Inth.

`inth-core` reads `branding` from schema-3 `/init` and publishes it as `snapshot.branding`, the web snapshot's name. An `/init` without it keeps the last value. An unknown value makes the `/init` unreadable, as the web wire reader does.

`ConsentTheme.showsBranding`, `ConsentTheme.branding` and the `com.inth.consent.BRANDING`, `BRANDING_PROVIDER`, `BRANDING_NAME` and `BRANDING_MARK` metadata keys are deprecated and no longer change the tag. A custom provider name or mark is no longer drawn.
