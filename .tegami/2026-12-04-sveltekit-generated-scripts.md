---
packages:
  "group:inth": patch
---

### Share the generated SvelteKit scripts with the server hook

`inth init` for SvelteKit now writes the vendor scripts to `src/lib/scripts.ts` and passes them to both `inthHandle` and `InthProvider`, so the server's banner offers the same categories as the browser's.
