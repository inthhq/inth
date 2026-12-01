---
packages:
  "group:sdk": patch
---

### The script loader no longer brings its own copy of valibot

The script loader's chunk included valibot because a module it imports also defined a valibot schema. On a first visit where the engine also loads, Next.js (Turbopack) downloaded and parsed valibot twice, about 13 KB each time. The schema now lives in its own module, so valibot comes only with the engine.
