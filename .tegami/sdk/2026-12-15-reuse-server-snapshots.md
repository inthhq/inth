---
packages:
  "group:sdk": patch
---

### Speed up repeat server renders with a bundled manifest

On a warm server, `firstPaintForRequest` validates a generated consent snapshot once and reuses the policy table across renders. It still checks expiry and resolves each visitor's consent separately. If the snapshot fails validation, the server requests the runtime manifest.

The generated snapshot and the nested policy data it shares with the server's first-paint result are now read-only. Use `structuredClone()` to copy either value before editing it.
