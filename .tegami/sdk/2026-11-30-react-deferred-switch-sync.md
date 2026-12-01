---
packages:
  "group:sdk": patch
---

### React and Next.js: category switches show their new state in the click

Under the deferred root that `@inth/nextjs` and the client provider use, a consent switch changed `aria-checked` one frame after the click. Screen readers and test tools such as Playwright's `check()` could read the old state. The switch now changes in the same click.
