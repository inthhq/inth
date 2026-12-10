---
title: Consent in WebViews
description: Sync consent from a Swift app into a WebView so your website
  follows app consent without showing a second banner.
group: frameworks
---

Pass consent from a Swift app into your website inside a WebView so web Inth follows the app's choice without showing a second banner.

The app remains the consent authority. The web page gets a read-only copy, shows no banner or dialog, writes no cookie, and sends no consent records. A "Cookie settings" link on the page opens the app's native preferences screen.

## What crosses into the page

Only consent state crosses into the WebView; subject ID, external ID, location, and records stay in the app.

| Field         | Value                                                                  |
| ------------- | ---------------------------------------------------------------------- |
| `ready`       | `true` once stored consent loads and a policy resolves                 |
| `permissions` | Effective permissions (optional categories stay `false` until `ready`) |
| `model`       | `opt-in`, `opt-out`, `none`, or `iab`                                  |
| `tcString`    | Committed IAB TC String when running native IAB TCF, else `null`       |
| `cmpId`       | Inth's CMP ID, `490`, when the app runs IAB, else `null`               |
| `gppString`   | IAB GPP string when GPP is on and a section applies, else `null`       |
| `revision`    | Snapshot revision number                                               |

## Allowlist trusted origins

List the origins permitted to receive consent, such as `https://www.example.com`. Only the top frame of a listed origin receives consent; unlisted origins and iframes behave like a normal browser.

Each entry must be `https://host` or `https://host:port`. Plain `http://` is allowed only for `localhost`, `127.0.0.1`, and `[::1]`. Paths, wildcards, non-ASCII hosts (use punycode `xn--`), and empty lists throw an error.

## Configure the website

Pass `webViewConsentSource()` as `consentSource` in your web Inth options. Inside a configured WebView it returns the native source; in a normal browser or during SSR it returns `undefined` and Inth runs normally. Import it from your framework's `/engine` entry (`@inth/react/engine` or `@inth/sdk/engine`):

```ts
import { webViewConsentSource } from '@inth/react/engine';

const options = {
	consentSource: webViewConsentSource(),
	// ...your existing options, such as projectUrl and mode
};
```

Pages that render a banner in server HTML will flash that banner until hydration because the server cannot detect a WebView. Resolve consent in the browser for pages opened in your app to avoid that flash.

## Ad tags and the IAB CMP APIs

Ad tags read consent through the IAB CMP APIs, so the injected script installs them on listed pages from the app's state. Web Inth under `webViewConsentSource()` mounts no CMP of its own.

| API        | Installed                                    | What ad tags get                                                                                                                          |
| ---------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `__tcfapi` | When the app runs IAB TCF (`model` is `iab`) | TCF v2 `ping`, `getTCData`, `addEventListener`, `removeEventListener` from the app's TC String. Calls wait until the app has a TC String. |
| `__gpp`    | When the app sends a GPP string              | GPP 1.1 `ping`, `addEventListener`, `removeEventListener`, `hasSection`, `getSection`, `getField`                                         |

Both answer ad tags in iframes through the `__tcfapiLocator` and `__gppLocator` frames, and both notify listeners when consent changes in the app. The answers come from the same code as web Inth's CMP. Do not load another CMP on these pages; the first one to define `__tcfapi` or `__gpp` keeps it.

The Google Additional Consent (AC) string does not cross into the page. `getTCData` in the WebView returns no `addtlConsent`, and the page gets no `addtl_consent` cookie. Google ad tags in the WebView see the TC String only, so Google ad tech providers outside the IAB Global Vendor List get no consent there. Request those ads natively, where Google Mobile Ads reads `IABTCF_AddtlConsent`.

## Configure the native app

Attach the helper before loading the first URL and keep the handle alive with the WebView.

`ConsentWebView` in `InthApple` adds a main-frame user script to `WKUserContentController` and pushes updates when consent changes:

```swift
import InthApple
import InthCore
import WebKit

final class SiteViewController: UIViewController {
    private let webView = WKWebView()
    private var consentSync: ConsentWebView?

    override func viewDidLoad() {
        super.viewDidLoad()
        view = webView
        guard let core = Inth.current else { return }
        do {
            consentSync = try ConsentWebView(
                webView: webView,
                core: core,
                allowedOrigins: ["https://www.example.com"]
            ) { [weak self] in
                self?.presentConsentPreferences()
            }
        } catch {
            assertionFailure("\(error)")
        }
        webView.load(URLRequest(url: URL(string: "https://www.example.com/")!))
    }
}
```

The initializer throws on invalid origins or if the `WKUserContentController` already serves a different core or allowlist (one controller equals one scope). The callback runs on the main actor; call `close()` to stop syncing while keeping the WebView open.

## Preferences and security

* **One-way flow.** Calls like `acceptAll()` are refused on the page. Opening preferences triggers `onPreferencesRequested` using a top-frame token so iframes cannot call it.
* **Revocation.** Updating consent in the app updates the open page; withdrawing an active category reloads the page unless `reloadOnConsentRevoked: false`.
* **Tamper resistance.** State is injected before page scripts run, cannot be redefined, and only accepts updates matching the WebView's random token. Closing the helper or removing an origin revokes optional categories on the page. See `packages/native-protocol/CONTRACT.md` for wire details.

## Verify the sync

1. Save a choice in the app, then open a listed origin in the WebView.
2. Confirm no banner shows. In the WebView's inspector, run `window.__inthNativeConsent.getState()` and compare `permissions`.
3. Change consent in the app while the page stays open. Confirm `getState().revision` increments and allowed scripts start.
4. Under IAB TCF, run `__tcfapi('getTCData', 2, console.log)` and compare `tcString` with the app's. With GPP on, run `__gpp('ping', console.log)` and compare `gppString`.
5. Open an unlisted origin. Confirm `window.__inthNativeConsent` is `undefined` and the site's own banner shows. `window.__tcfapi` may exist there: it is the site's own CMP, not the app's.

Inspect the WebView with Safari Web Inspector.
