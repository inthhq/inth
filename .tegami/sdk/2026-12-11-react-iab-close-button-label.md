---
packages:
  "group:sdk": patch
---

### Translate the close button label on the React IAB banner

The close button on the React IAB banner was always named "Close", whatever the banner's language. Screen readers now hear the active language's `common.close` text, such as "Schließen" in German or "Fermer" in French. The other web adapters already did this.
