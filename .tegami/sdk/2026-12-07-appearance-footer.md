---
packages:
  "group:sdk": patch
---

### `appearance.footer`: seamless or divided consent prompt footer

A policy's `presentation.appearance` now supports `footer?: 'divided' | 'seamless'`. `divided` (the default) draws a hairline divider and tinted band behind the footer actions; `seamless` drops the divider, tinted band, and top footer padding on collapsed prompts so the prompt reads as one surface, while keeping the divider whenever choices are expanded.

The stock stylesheets stay unchanged: `generatePolicyAppearanceCSS` emits the seamless rules inside `@layer components` only when a policy sets `footer: 'seamless'`. Site CSS outside that layer and `--consent-surface-footer-background` / `--consent-banner-border-width` overrides still win.
