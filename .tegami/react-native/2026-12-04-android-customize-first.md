---
packages:
  "@inth/react-native": patch
---

### Android: Customize comes first on the consent banner

The Compose consent screens now order the first layer's buttons as the web banner does: Customize on its own row, then Reject and Accept side by side at equal weight. The notice puts Privacy settings before its acknowledgement. Customize is the quiet button on every first layer; on the contract-2 screens it used to be the accent button.

The envelope's own action order and the test tags do not change.
