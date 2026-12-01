---
packages:
  "group:sdk": patch
---

### Less work while a first visit loads the consent engine

- The session runtime no longer runs the legacy (v3 and c15t) record readers when no cookie or `localStorage` entry they read exists. Each reader read `document.cookie` several times on every page load. A stored legacy record is read and imported as before.
- Under a deferred React root, such as `@inth/nextjs`'s `InthProvider`, a `useScriptLoader` loads the script loader through the engine once the engine has attached. That chunk no longer brings copies of modules the engine already loaded: 21 KB less JavaScript on the Next.js quickstart's first visit. A page that already asked for the loader before the engine, such as a returning visitor whose stored choice lets a script run, keeps to that request.
