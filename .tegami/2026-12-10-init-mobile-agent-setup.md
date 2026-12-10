---
packages:
  "group:inth": minor
---

### Support mobile apps in `inth init` and remove `inth mobile setup`

`inth init` now detects Expo, bare React Native, NitroUI, Swift, and Android apps (or accepts `--framework expo|react-native|nitro-ui|swift|android`) and generates a mobile agent setup prompt using the same project selection and 72-hour sandbox flow as web apps. Removed the standalone `inth mobile setup` scaffolding command.
