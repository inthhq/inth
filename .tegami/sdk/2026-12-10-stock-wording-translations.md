---
packages:
  "group:sdk": patch
---

### Translate 13 previously English-only stock wording slots

All 13 unlocked user-visible stock wording slots (`status.exercised`, `control.opt-back-in`, `confirm.opt-back-in`, `confirm.opt-back-in.yes`, `note.needs-guardian`, `note.stale-view`, `note.right-exercised`, `note.prohibited`, `links.label`, `dialog.heading.rights`, `dialog.heading.choices`, `announce.saved`, and `announce.rejected`) now map to `@inth/sdk-translations` keys and ship machine-translated text across all 52 non-English stock languages in `STOCK_TRANSLATIONS`.
