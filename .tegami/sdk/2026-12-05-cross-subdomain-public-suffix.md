---
packages:
  "group:sdk": patch
---

### Fix `crossSubdomain` on hosts such as `app.example.co.uk`

With `storageConfig: { crossSubdomain: true }`, the SDK used the last two labels of the host as the shared domain. On a host under a multi-label public suffix, that is the suffix itself: `.co.uk`, `.com.au`, `.vercel.app` or `.github.io`. Browsers refuse cookies on a public suffix, so no consent cookie was stored, and server adapters treated returning visitors as new. The SDK also sent the suffix as the consent property, which the Inth API refuses, so consent was not recorded.

The SDK now uses the site's registrable domain: `example.co.uk` for `app.example.co.uk`, and `my-app.vercel.app` for `my-app.vercel.app`. The browser finds it with a test cookie, which it removes at once. `getRootDomain()` returns the same domain.

Server first paint in the framework adapters finds it with the Public Suffix List (`tldts`), which only `@inth/sdk/server` loads. If you call `resolveFirstPaint()`, `firstPaintForRequest()` or `readVerifiedState()` yourself with `crossSubdomain`, pass `rootDomainOf: registrableRootDomainOf` from `@inth/sdk/server`; without it they keep using the last two labels.

The SDK now logs a warning when a consent cookie does not read back after it is written, such as when `defaultDomain` names a public suffix.
