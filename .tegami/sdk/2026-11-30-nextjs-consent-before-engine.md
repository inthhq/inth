---
packages:
  "group:sdk": patch
---

### Next.js: the resolved policy and a banner Accept or Reject apply before the consent engine loads

On a Next.js page whose layout passes `state={resolveConsent()}` without awaiting it, the consent engine loads after the page's priority images when the visitor still has to choose. Two things used to wait for it.

- `useSnapshot()` now reports the policy the server resolved from hydration: `resolution` is `matched` and the first layer, the banner and the gates are the server's. Before, `resolution` stayed `unconfigured` until the engine's first `/v1/consent/init` answered, about 3.5 s into a first visit on a slow phone.
- Accept and Reject on the banner's first layer now take effect in the tap. `effectivePermissions` and `explicitChoice` change at once, the scripts the choice allows start, scripts it denies stay off, and the banner closes. The server sends the outcome of each button with the page. When the engine loads, its session records the same choice once, at the time of the tap, and sends it to `/v1/consent/commands`. Before, the choice took effect only after the engine loaded, about 2.3 s after the tap on a slow phone.

Until the engine records it, the choice is kept in localStorage (`inth-pending-tap`). A reload in that time does not show the banner again, applies the same choice, and the engine records it then. A kept choice for another policy is dropped, and the banner asks again.

If the backend refuses the save, the session drops what it refused, as it does for any save: a refused grant closes its gates again and the banner asks again. Scripts the tap already started keep running. A choice this browser already stored wins over a kept tap, and the tap is not recorded.

Plain scripts under a policies session (a `src` and a purpose as their `category`, nothing the loader must check) now start in the tap when the choice opens their gate, and the engine's script loader adopts them when it loads, so each runs once. Before, they waited for the engine. Scripts that name a service, a vendor or a category condition still wait for it.

Customize, Save and later changes still go through the engine. A notice, an opt-out policy with no first layer, and a policy that asks nothing have no Accept or Reject to apply early, and work as before.
