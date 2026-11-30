---
packages:
  "group:sdk": patch
---

### Lifecycles run as explicit state machines, which fixes stalls, leaks and lost choices

The SDK's start-up, retry, loading and dispose logic now runs as explicit state machines, built on a copy of XState's compact FSM (MIT). Work a state starts, such as a timer, a listener or a request, ends when the state ends. This fixes these bugs:

- **Start-up and retries:** init retries no longer stop for good when an old retry hangs. A second `start()` no longer runs start-up twice. A refresh after a failed start runs the rest of start-up. A failed first consent-state read is retried.
- **Consent gates:** a refresh after a failed policy request no longer opens gates from local choices that were never recorded.
- **Dispose:** a disposed session, kernel or stand-in no longer applies late answers, starts new work or keeps timers and listeners. A choice made just before dispose is still sent.
- **Requests that never answer:** `/init` and `/commands` give up after 10 seconds and `/state` after 3. Held network requests are answered as blocked after 10 seconds without consent. UI files that never load fail after 10 seconds and are tried again. A revocation reload waits at most 30 seconds for local writes.
- **Saves and choices:** a refusal pressed while an account lift is out is no longer overwritten. A confirmation opened before the engine loaded stays open. The record is written again after a storage lock failure. `clear()` forgets a banner dismissal.
- **IAB TCF and GPP:** vendors' `__tcfapi` event listeners survive a policy change. `getVendorList` serves the current policy's list. One failed vendor-list download no longer fails readiness for good. Disposing one handle no longer removes a stub another handle still uses.
- **UI:** a dialog that fails to load brings the banner back, and the next open loads it again. A failed UI file is not loaded again on every render. Actions taken before the UI loaded all run, in order.

Changes you may notice:

- `kernel.set.user({ externalId })` without an identity token now signs a signed-in session out, as `commands.identify()` does.
- A lazy IAB call queued before the IAB module loaded now rejects when the module fails to load. Handle the rejection where you call it.
- `initializeIABStub()` and `initializeGPPStub()` now count holds. Each call needs its own `destroy()` before the stub goes.
