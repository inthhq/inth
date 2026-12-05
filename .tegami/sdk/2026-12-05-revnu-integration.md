---
packages:
  "group:sdk": patch
---

### Add a Revnu integration

`@inth/integrations/revnu` loads the Revnu Tag after `measurement` is granted. It loads the tag in Revnu's pending state and passes each grant and refusal to `revnu.consent()`. A refusal deletes Revnu's visitor and attribution cookies. The Inth server can also load Revnu, with `siteKey` as its one setting.

```ts
import { revnu } from "@inth/integrations/revnu";

revnu({ siteKey: "rk_YOUR_SITE_KEY" });
```
