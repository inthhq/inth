---
packages:
  "group:sdk": patch
---

### Read the IAB banner's description when it opens as a dialog

When the IAB TCF banner blocks the page, or a visitor reopens it from the privacy choices link, screen readers now read its description after the title: "We and our N partners store and/or access information…". Before, they read only "Privacy Settings, dialog" and stopped.

The dialog's description is that one paragraph. The purpose list and the legitimate interest note are not part of it. A banner that does not block the page is unchanged. This applies to every web package.
