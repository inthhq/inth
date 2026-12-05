---
packages:
  "@inth/react-native": patch
  "@inth/nitro-ui": patch
---

### iOS: policy comes only from your Inth project

React Native and Nitro apps on iOS ran an older consent engine that could also take a policy written in code or bundled in the app. iOS now runs on the same policy session as Android and web, and takes policy only from your Inth project.

- `com.inth.policy.rules` and `com.inth.policy.resource` in `Info.plist` stop the launch. The bridge logs `INTH_CONFIGURATION_RETIRED` and names the key. Remove both keys and the policy file from the app bundle.
- A launch without network starts from the last policy the device fetched. A first launch that has never reached your project shows no prompt, keeps every optional category denied, and fetches again when the app returns to the foreground or the network comes back.
- `reset()` now starts a new subject id, as it does on Android, so a record made after the wipe is never filed under the subject who withdrew.
- Requests carry `x-inth-vendors` when you declare `vendors`, as Android does.

Saving a choice now takes about 14 ms on the device instead of under 1 ms. That is well inside the 50 ms budget. Making it faster is open work.
