---
packages:
  "@inth/react-native": patch
  "@inth/nitro-ui": patch
---

### The Privacy Choices link shows the choicemark outside California

On SwiftUI, Compose, React Native and Nitro UI, the Privacy Choices link used to show California's opt-out icon in every region. It now shows that icon only when the policy asks for it on a right, as on the web. Everywhere else the [choicemark](https://choicemark.org) leads the title, tinted with its color.
