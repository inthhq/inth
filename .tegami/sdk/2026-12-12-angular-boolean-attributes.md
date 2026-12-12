---
packages:
  "group:sdk": patch
---

### Accept bare boolean attributes on Angular components

Boolean inputs such as `noStyle`, `disableAnimation`, `showPrompt`, `showTrigger` and the primitives' `disabled` now accept a bare attribute, as native ones do. `<inth-consent-banner noStyle />` compiles under `strictTemplates` and means `true`. `noStyle="false"` means `false`. An input you leave unset still uses the setting from `provideInth()`.
