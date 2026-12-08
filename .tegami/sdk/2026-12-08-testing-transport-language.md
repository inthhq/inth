---
packages:
  "group:sdk": patch
---

### Serve translated wording from the in-memory testing transport

`createSessionTestingTransport()` from `@inth/sdk/testing` takes a `languages` option, such as `['en', 'de', 'ar']`. A session that asks for one of them gets Inth's stock wording in that language, so `useSetLanguage('ar')` in a test, story or demo shows Arabic copy, not just a right-to-left English banner. Without the option the transport answers as before, with English slots for every language.
