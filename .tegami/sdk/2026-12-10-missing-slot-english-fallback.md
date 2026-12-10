---
packages:
  "group:sdk": patch
---

### Fall back to stock English when a wording pack omits a slot

When a published wording pack does not include a slot expected by a newer SDK version (such as a button label or panel string like `status.always-on`), `createSurfaceText` and the static first-paint banner now fall back to stock English tagged `lang="en"` instead of rendering blank buttons or empty labels. The console error is preserved and now notes the English fallback. Rows explicitly sent empty by a wording pack stay empty, and missing notice carriers still refuse delivery.
