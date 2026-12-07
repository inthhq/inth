---
packages:
  "@inth/react-native": patch
---

### Mobile WebViews: ad tags read consent through `__tcfapi` and `__gpp`

The WebView helpers (`ConsentWebView` in Swift and Android, `useWebViewConsent()` in React Native and nitro-ui) passed the app's TC string and GPP string to listed pages, but defined no IAB CMP API. Ad tags read consent only through those APIs, so they found no CMP.

The document-start script now installs both, fed from the state it already receives:

- `__tcfapi` (TCF CMP API v2) under an `iab` model: `ping`, `getTCData`, `getInAppTCData`, `addEventListener` and `removeEventListener`. Until the app has a TC string, a stub answers `ping` and queues the rest. A TC string counts only once the app's state is ready. If IAB stops applying before any TC string, the stub becomes an outside-TCF API (`gdprApplies: false`) under the app's CMP ID, so queued callers get an answer. `getVendorList` answers `null`, because the page has no vendor list.
- `__gpp` (GPP CMP API 1.1) once the app sends a GPP string: `ping`, `addEventListener`, `removeEventListener`, `hasSection`, `getSection` and `getField`.
- The `__tcfapiLocator` and `__gppLocator` frames and their `postMessage` handlers, so ad tags in iframes reach both APIs.

Listeners hear each consent change the app pushes. The answers come from web Inth's own CMP API code, so a page answers as a web page with the same TC string would. The script still runs only in the top frame of a listed origin. It grows from about 2.5 KB to about 66 KB, most of it the IAB TC string decoder.
