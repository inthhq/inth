---
packages:
  "group:sdk": patch
---

### Astro's server banner offers the categories of `inth.client.ts`

The banner offers only the categories the site declares. The `@inth/astro` middleware now reads the `scripts` and `networkBlocker` of your `clientEntrypoint` (`src/inth.client.ts`), as the browser does. A site that declares its vendor scripts only there, as the quickstart does, now gets a banner in its first HTML. Before, the server saw no categories and rendered none.

The middleware imports the client entrypoint on the server, so keep browser-only code inside its callbacks.
