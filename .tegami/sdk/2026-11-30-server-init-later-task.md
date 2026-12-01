---
packages:
  "group:sdk": patch
---

### Shorter long tasks while a first visit loads the consent engine

Two recent changes made the browser do more work at once while the consent engine starts on a first visit, under `@inth/nextjs` and other deferred React roots. A slow phone could not handle a tap during that time.

- The session applied the server's `/init` answer, and rendered the banner from it, in the task that started the session. It now takes the answer in the next task, as it would a fetched one. Consent still resolves with no `/init` request.
- The engine handed each surface change to the deferred shell in the commit that made it, so the shell re-rendered inside the engine's own commits while the page loaded. It now does that only after the visitor has pressed, clicked or typed. A category switch still shows its new state in the click.

- In `@inth/svelte`, the deferred engine now attaches once its session can answer, as the React deferred root does. A save made before the engine loaded no longer finds an engine without a banner and gets refused.
