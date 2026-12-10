---
packages:
  "@inth/react-native": patch
  "@inth/nitro-ui": patch
---

### Cap iOS card height so large text in landscape stays on screen

`FirstLayerCard` now measures the footer and the branding pill above the card and caps total card height to the available safe-area height. At normal text sizes the text area keeps its 60% screen cap with the footer pinned below it; when remaining text height would drop below 120pt (such as AX3–AX5 Dynamic Type in landscape), the footer scrolls inside the card so the title, close button, and all actions stay on screen and reachable.
