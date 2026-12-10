---
packages:
  "@inth/react-native": patch
  "@inth/nitro-ui": patch
---

### Meet 4.5:1 contrast on iOS partner status chips

The active ("On" and "Partly on") `StatusTag` chips in the iOS partner lists now use an opaque fill (`primary.blended(toward: surface, fraction: 0.86)`) and adjust the label colour per appearance to at least 4.5:1 WCAG contrast against that fill in light and dark mode, across system, paper, and custom accent themes.
