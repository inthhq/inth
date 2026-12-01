---
packages:
  "group:sdk": patch
---

### Load the script loader once a script may run

Under a deferred React root, such as `@inth/nextjs`'s `InthProvider`, a `useScriptLoader` no longer loads the script loader while none of its scripts may run, as on a first visit that has granted nothing yet. The loader loads when the visitor's choice or the policy allows one of them. Until then the hook registers the scripts' categories and vendors itself, so the banner asks about the same categories and lists the same vendors. A plain script (a `src` with element attributes only) the choice allows starts in the same task as the choice, before the loader's chunk arrives.

Scripts that may run at once still start the loader at once: `alwaysLoad` scripts, `necessary` scripts and any script the policy or a stored choice allows. So do scripts that set `observeConsentBeforeLoad` with `onConsentChange` or carry IAB fields, and every script of a hook given `onDebug`.

While the loader waits, `getScriptDiagnostics` and the dev tools do not list the hook's scripts.
