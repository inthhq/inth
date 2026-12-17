---
packages:
  "group:sdk": patch
---

### Fix cache errors when building the browser SDK from source

Parallel builds of the browser SDK now keep separate Rspack caches for each script. This prevents cache write errors during local builds. The published scripts and types are unchanged.
