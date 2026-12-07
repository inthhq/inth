---
packages:
  "@inth/nitro-ui": patch
---

### NitroUI: screen readers hear the consent surfaces open

NitroUI views carry no accessibility labels or roles, so `ConsentBanner` could open over the app without VoiceOver or TalkBack saying anything. The banner now speaks its title once when it opens. `ConsentDialog` speaks its title too, and on iOS VoiceOver moves to the dialog. Tests can read what was spoken from `createTestConsentClient().announcements`.

Buttons and switches drawn by these components still have no role or on/off state for a screen reader, because NitroUI's `View` has no accessibility properties yet. The stock native screens, which `InthProvider` shows by default, are fully accessible.
