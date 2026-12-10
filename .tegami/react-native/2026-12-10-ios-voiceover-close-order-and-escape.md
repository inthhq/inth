---
packages:
  "@inth/react-native": patch
  "@inth/nitro-ui": patch
---

### Improve VoiceOver close-button order and add escape action on iOS card and notice

On iOS full-page and card first layers, `accessibilitySortPriority` inside `.accessibilityElement(children: .contain)` now places the close button immediately after the title instead of after the footer and branding pill, while keeping initial VoiceOver focus on the title. Added `.accessibilityAction(.escape)` to `FirstLayerCard` (choice and notice) and the full-page notice overlay so the two-finger Z scrub closes closable prompts while leaving blocking first layers open.
