---
packages:
  "@inth/react-native": patch
---

### Swift: declare vendors in code and gate them

Set `codeVendors` on `InthAppleConfiguration` to declare vendors your policy does not list, as the web SDK's `vendors` option does. Each `CodeVendor` names an id, a category and a display name. Before, `has(.service(id))` answered `false` for any service the policy did not list. Now:

- `has(.service("acme-chat"))` follows the vendor's category.
- `codeVendors()` lists the vendors to show switches for, and `saveCodeVendors(["acme-chat": false])` switches one off on this device. A refused vendor's gate stays closed while its category is granted. Nothing is sent to Inth, and `reset()` forgets the refusal.
- `snapshot().refusedServices` lists the refused ids.

A vendor the policy already holds keeps the policy's own switch and gate. The stock consent screens and the React Native bridge do not show these switches yet.
