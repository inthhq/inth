---
packages:
  "group:sdk": patch
---

### `appearance.footer`: seamless or divided consent prompt footer

A policy's `presentation.appearance` now supports `footer?: 'divided' | 'seamless'`. `divided` (the default) draws a hairline divider and tinted band behind the footer actions; `seamless` drops the divider, tinted band, and collapsed top footer padding so the prompt reads as one surface. When choices are expanded, the footer stays seamless and shows a quick background gradient fade above the actions instead of re-showing the hairline divider.

The stock stylesheets stay unchanged: `generatePolicyAppearanceCSS` emits the seamless rules inside `@layer components` only when a policy sets `footer: 'seamless'`. Site CSS outside that layer and `--consent-surface-footer-background` / `--consent-banner-border-width` overrides still win.
