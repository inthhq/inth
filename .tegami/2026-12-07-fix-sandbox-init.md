---
packages:
  "group:inth": patch
---

### Fix sandbox provisioning in `inth init`

Signed out, `inth init` failed with "undefined is not representable in the target union" before it created a sandbox project. It failed while adding `.env.local` and `.inth/claim.json` to `.gitignore`. `inth init` now creates the 72-hour sandbox, writes its credentials to `.env.local`, and adds both files to `.gitignore`.
