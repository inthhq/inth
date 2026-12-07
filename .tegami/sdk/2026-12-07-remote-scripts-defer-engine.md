---
packages:
  "group:sdk": minor
---

### `remoteScripts` starts scripts sooner and no longer loads the consent engine at once on every page

With `remoteScripts: true`, React, Next.js, TanStack Start, Nuxt, SvelteKit, Angular and Astro loaded the consent engine as soon as the page opened, even for a first-time visitor whose remote scripts could not run until they chose. The scripts themselves waited for the engine's script loader.

- The engine now waits, as it does without `remoteScripts`, unless a script the Inth server lists for the page runs at once: one that sets `alwaysLoad`, or one whose category or vendor gate is already allowed, including by a returning visitor's stored choice. A marketing pixel waits for the visitor's choice, and that choice loads the engine. The engine still loads at once when the browser has no first paint to read the list from, such as a Next.js or TanStack Start root whose consent state is still streaming when it hydrates.
- A server render now starts the listed scripts a returning visitor allows from the HTML, as it already did for `scripts` in code, in React, Next.js, TanStack Start, Nuxt, SvelteKit and Angular, when it has the visitor's verified state (`firstPaintInput.state`). Their setup steps run inline and the script loader takes the element over when it mounts. A vendor that a script in code also loads is left to that script, and a browser that keeps vendor-level refusals leaves the listed scripts to the loader.
- The inline step runner moved to `@inth/sdk/manifest-runtime/inline-start`. `@inth/integrations` re-exports it, and browser bundles still don't include it.
