---
packages:
  "group:sdk": patch
---

### Keep the ConsentGate placeholder inside its box

The placeholder now uses `box-sizing: border-box`, so it no longer spills about 34px past the gate's edges on pages without a global border-box reset.
