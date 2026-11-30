---
packages:
  "group:sdk": patch
---

### `createConsentRuntime` on a hosted backend runs on the policies session

- **A site that draws its own UI gets its policy.** `createConsentRuntime` with a `projectUrl` and no `mode`, or with a `contract`, now builds the policies session runtime, which reads the backend's answers. Gates, `effectivePermissions`, `promptRequirement`, `activeUI`, saves and scripts work. With a `mode` (`testing()`, `offline()`, `manifest()`, `hosted()` or a transport of your own) it behaves as before.
- **Not filled yet: `snapshot.resolution` and `snapshot.policyRule`.** On a hosted backend they keep their default values, so `resolution.status` does not become `matched` and `resolveConsentPresentation({ policy: snapshot.policyRule })` describes the default rule, not the visitor's policy. Until they are filled, decide what to draw from `promptRequirement`, `activeUI` and `effectivePermissions`.
- **No development warning** for a script whose vendor nothing declares when the site runs on the policies session.
