---
packages:
  "group:sdk": patch
---

### While the browser sends GPC, "allow again" is shown disabled with the reason

- **The control is shown, not hidden.** While a visitor's browser sends Global Privacy Control and the policy binds GPC to an opt-out right, the consent UI shows that right's "Allow" option disabled, with the pack's sentence beside it and as its accessible description: "Your browser's Global Privacy Control signal is on, so this stays off." Before, the control was left out.
- **The lift is refused everywhere.** `optIn()` answers `{ ok: false, reason: 'gpc-active' }`, and a session `press` with `lift: true` or a `confirm` answers `{ ok: false, reason: 'signal-active' }`. Once the browser stops sending the signal, the lift asks for confirmation and goes through.
- **A custom UI can ask first.** `session.liftRefusal(right)` returns `'signal-active'` while the lift would be refused, and nothing otherwise. Use it to disable your own control and say why.
