---
packages:
  "group:sdk": patch
---

### Keep the ConsentGate placeholder inside its box

The stock `ConsentGate` placeholder now uses `box-sizing: border-box`. Before, it set `width: 100%` and `height: 100%` with padding and a border on top, so on a page without a global border-box reset it came out about 34px too wide and too tall for the box you gave the gate (with the default padding and border), spilling past its right and bottom edges. A width or height you set on the placeholder through its slot class now includes its padding and border as well.
