---
packages:
  "group:sdk": patch
---

### Load the provider's script loader without duplicate engine modules

`InthProvider` with `scripts`, under a deferred root such as `@inth/nextjs`'s, imports the script loader the way the engine's other loader import does. With Turbopack, that import no longer fetches a 21 KB chunk of modules the engine already loaded.
