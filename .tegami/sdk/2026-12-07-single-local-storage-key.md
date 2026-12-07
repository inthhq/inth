---
packages:
  "group:sdk": minor
---

### Consolidate steady-state browser storage to a single `inth` entry

After a consent choice settles in a browser with Web Locks, the SDK now keeps only one `localStorage` key (`inth`) and one cookie (`inth`):

- The cached `/v1/consent/init` policy view (D7) is stored inline as `keptInit` inside `localStorage['inth']` instead of a separate `inth-init-policy` key. It is omitted automatically if writing the full record hits `localStorage` quota, and never enters the cookie. Existing standalone `inth-init-policy` keys are read as a fallback and removed on the next update.
- `inth-outbox-v2` is removed automatically once the queue is empty and the stored `inth` record holds the latest stream generation (`clearGen === 0`, no pending/replacement metadata, Web Locks active). It remains in `localStorage` while commands are queued offline, without Web Locks, or after `clear()`.
