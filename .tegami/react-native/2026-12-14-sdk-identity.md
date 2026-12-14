---
packages:
  "group:mobile": patch
---

### Identify the SDK on consent init

Inspect the `x-inth-sdk` request header on `GET /v1/consent/init` to see the package, version and mode. The Swift and Kotlin SDKs report `inth-swift` and `inth-kotlin`. React Native and Nitro UI report their own package names. In a browser, React Native sends `sdk` and `mode` as query parameters on cross-origin requests.
