import { eslintCompatPlugin } from "vite-plus/lint/plugins";

import { noManualQueryAppendRule } from "./rules/no-manual-query-append.ts";

/** Repository-wide invariants for `packages/sdk/**` source code. */
const sdkPlugin = eslintCompatPlugin({
  meta: { name: "sdk" },
  rules: {
    "no-manual-query-append": noManualQueryAppendRule,
  },
});

export default sdkPlugin;
