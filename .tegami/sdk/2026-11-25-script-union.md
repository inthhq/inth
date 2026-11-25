---
packages:
  "group:sdk": patch
---

### `Script` is a union type

A `Script` now names its gate with `category`, `service` or `purpose`, so `category` is no longer required. `Script` became a union of those three shapes (`ScriptFields & ScriptDeclaration`), and an interface can't extend a union: `interface MyScript extends Script {}` stops compiling. Write `type MyScript = Script & { … }` instead, or extend `ScriptFields` and pick one shape of `ScriptDeclaration`.
