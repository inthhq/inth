---
packages:
  "group:sdk": patch
---

### Ensure dark policy brand text colour meets 4.5:1 contrast

When a policy defines a dark palette whose button colour has less than 4.5:1 contrast against its dark surface (for example `#2F66DF` on `#121212` at 3.65:1), the web SDK now keeps the brand hue and lightens `--_p-primary-text` / `dark.primaryText` until contrast reaches at least 4.5:1, while leaving the filled button colour (`--_p-primary`) and its label (`--_p-text-on-primary`) unchanged. Dark button colours that already pass 4.5:1 are kept as written.
