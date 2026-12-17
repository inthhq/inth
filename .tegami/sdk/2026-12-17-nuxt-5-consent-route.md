---
packages:
  "group:sdk": patch
---

### Run the Nuxt consent route on the Nuxt 5 alpha

On Nuxt 5 with Nitro v3, `@inth/nuxt` built and rendered the banner, but its consent route returned HTTP 500 for `/v1/consent/init`, `/v1/consent/wording` and consent writes. The route now runs on Nuxt 5, and the module's server code no longer needs Nuxt's Nitro v2 compatibility layer, so the `NUXT_B9003` build warning is gone.

Two more things now hold on Nuxt 5: a runtime override of `NUXT_PUBLIC_INTH_ROUTE_PREFIX` or `NUXT_PUBLIC_INTH_MODE_TYPE` no longer reaches the browser, and a `projectUrl` that names a route of your own app is read in-process during the server render.

Nuxt 3 and 4 run the same server code as before. `@inth/nuxt` accepts Nuxt 5 prereleases as a peer and now installs `@nuxt/kit` 4.6 or later, which also works in a Nuxt 3 app.
