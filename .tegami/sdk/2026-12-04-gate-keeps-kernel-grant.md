---
packages:
  "group:sdk": patch
---

### Gated content loads once after a banner tap

In React and Vue, `ConsentGate` read the live session once the engine's consent UI attached. A banner tap applied before the session woke was already in the provider's state, but not yet in the session. For a moment the gate closed, then opened again, so a gated iframe loaded twice. The gate now stays open while the session catches up.
