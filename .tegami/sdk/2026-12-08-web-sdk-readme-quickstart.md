---
packages:
  "group:sdk": patch
---

### Update web SDK READMEs with CLI quick start and per-package translation imports

- Added a Quick start section using `npx @inth/cli init` ahead of manual setup steps across `@inth/sdk` and every framework package README.
- Updated translation import examples to use each framework package's `translations/<language>` entry instead of `@inth/sdk/translations`.
