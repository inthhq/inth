---
packages:
  "@inth/cli": patch
---

### Explain credential store failures during sign-in

Cancelling a macOS Keychain prompt now exits with code 130. When a Linux keyring cannot save a session, the CLI suggests how to check access and run supported commands headlessly.
