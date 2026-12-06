---
packages:
  "group:sdk": minor
---

### `remoteScripts` works in Vue, Nuxt, Svelte, Angular and Astro

`remoteScripts: true` loads the `@inth/integrations` scripts a project added on the Inth server, with no script in the site's code. It worked in React, Next.js, TanStack Start and the script tag only.

- Vue, Nuxt and Astro now accept the option and pass it to the runtime. Before, they dropped it and no remote script loaded.
- Astro registers the script loader for a site that sets `remoteScripts` and lists no `scripts`.
- Nuxt, SvelteKit, Angular and Astro load the consent engine at once on a page with `remoteScripts`, instead of after the first paint. Only the engine's script loader runs these scripts, so a first-time visitor's remote scripts no longer wait for a tap.
- Svelte preloads the script loader chunk for a page with `remoteScripts` and no `scripts`.
