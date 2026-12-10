## @inth/nuxt@1.0.5

### The choicemark on `PrivacyChoicesLink` and the dialog trigger

`PrivacyChoicesLink` now shows the [choicemark](https://choicemark.org) before its label wherever the policy doesn't ask for California's opt-out icon. In other US states and outside the US, the link used to have no icon. California links still show the CPPA opt-out icon after the label.

`ConsentBannerTrigger` and the trigger toolbar's preferences button now draw the choicemark by default. Pass `icon="branding"` (or `triggerIcon: 'branding'` in Vue and Nuxt) to keep the Inth mark. `'fingerprint'` and `'settings'` still work where they did. Svelte and Angular triggers gain an `icon` option for this. The choicemark uses `currentColor`, so it follows your theme.

### Check consent at server first paint with `has()`

The result of `resolveFirstPaint()` now has a `has(target)` method. Pass a purpose, a `{ service }` the policy declares, or a `{ service, operation }` to find out whether it is allowed at first paint:

```ts
const paint = await resolveFirstPaint(options);

if (paint.has("analytics")) {
  // render the analytics tag on the server
}
```

To check a serialized `FirstPaintPayload`, such as one passed from a server loader to the page, use `firstPaintHas(paintOrPayload, target)`. It accepts a `FirstPaint` or a `FirstPaintPayload`. Import it from `@inth/sdk/session`, `@inth/react/server`, `@inth/react/engine`, `@inth/nextjs/server`, `@inth/nextjs/pages`, `@inth/tanstack-start/server`, `@inth/astro/server`, `@inth/svelte/kit`, `@inth/vue/engine`, `@inth/nuxt/engine`, or `@inth/angular`.

Services declared only in code, and IAB TCF vendor checks, stay closed until the browser session runs.

### Apply GPC at server first paint

`resolveFirstPaint` now applies a page request's `Sec-GPC: 1` header before it computes gates and chooses the banner. A purpose the policy binds to GPC, such as marketing under a sale or share opt-out, closes at first paint when a new or reasserted binding applies. Before, it stayed open until the browser session started.

When verified state records that the visitor opted back in, first paint reapplies the binding only after GPC has been observed absent. The consent cookie does not record an opt back in, so without verified state first paint applies GPC again. The header applies to that render only. Nothing is recorded or sent.

## @inth/nuxt@1.0.4

### Follow the page's colour scheme by default in `inth.js`

When `ui.colorScheme` is unset (or `null`), `inth.js` now follows the page's colour scheme instead of switching to dark mode from the visitor's OS preference. It reads explicit theme classes (`.dark`, `.inth-dark`, `.light`) and attributes (`data-theme`, `data-color-scheme`, `data-bs-theme`, `data-mode`) on `<html>` and `<body>`, computed CSS `color-scheme`, and painted page background luminance, defaulting to light on an unstyled canvas. Pass `ui: { colorScheme: 'system' }` to follow `prefers-color-scheme` directly.

### Follow the page's colour scheme by default across all web SDKs

- Shared page colour-scheme detection (`watchPageColorScheme` / `resolvePageDarkMode`) now lives in `@inth/sdk/ui/utils/color-scheme` and powers `setupColorScheme(undefined)` across React, Next.js, TanStack Start, Vue, Nuxt, Svelte, Solid, Angular, Astro, and `inth.js`.
- Sites that use `data-theme`, `data-color-scheme`, `data-bs-theme`, `data-mode`, CSS `color-scheme`, or a dark `<body>`/`<html>` background are now detected automatically alongside `.dark`.
- `@inth/astro` no longer defaults `colorScheme` to `'system'`; leaving `colorScheme` unset follows the page's colour scheme instead of flipping light sites to dark mode under OS dark mode. Pass `colorScheme: 'system'` to follow `prefers-color-scheme` directly.

## @inth/nuxt@1.0.3

### Keep a static-banner choice made just before a reload

On a Vue, Svelte, React or Astro site with the build-time static banner, a visitor who tapped Accept or Reject and reloaded within about two seconds could get the banner back with no choice saved. This happened mostly on slow phones. The choice was still in storage, waiting to be saved, but the static banner didn't check there. Now it does: the banner steps aside and the consent engine loads at once and applies the choice. Rebuild your site to pick up the change, because the check runs in the inline script the build writes into your HTML.

### Split the script tag into a thin boot shell and per-container packs

`inth.js` and `inth.hosted.js` now ship as a 15.4 KiB brotli boot shell with separate per-container stylesheets (`inth.card.js`, `inth.strip.js`, `inth.pill.js`, and `inth.drawer.js`), moving the full consent engine into `inth.engine.js` to load on demand when a visitor interacts, opens Customize, or hits a feature outside the stock first-layer choice banner. Returning visitors resolve synchronously from `localStorage` with zero network requests, and the shell consumes pre-attached init data and prepended container parts so a single script response can render the first-layer prompt.

## @inth/nuxt@1.0.2

### Always list strictly necessary uses in the privacy settings dialog

A page that declares no consent purposes used to open an empty privacy settings dialog. The dialog now always shows the "Strictly Necessary" row as always on, unless the policy already offers its own switch for necessary uses.

### Faster first load on Astro `hosted()` pages

`astro build` now prerenders a static banner and defers the consent engine until the visitor interacts or grants consent. On mobile, added transfer drops from 205 KB to 29 KB and the banner shows in 0.47 s instead of 3.08 s.

### Keep the banner in the page's corner when its language is right to left

An Arabic or Hebrew banner on a left-to-right page no longer jumps to the other corner. The banner's position now follows `<html dir>`, while text inside it still flows right to left.

### The `ConsentGate` button grants its category

Clicking "Enable {category} consent" now grants that one category and loads the gated content. Other categories keep their current values. The button still opens the preference dialog when a single grant isn't possible, such as under IAB TCF or an opt-out policy.

`@inth/sdk/surface-actions` exports `grantConsentGateCategory(kernel, category)`. Angular's `ConsentButton` takes a `performDefaultAction` input, and `ConsentGateHarness` adds `canEnable()` and `enable()`.

### Keep the ConsentGate placeholder inside its box

The placeholder now uses `box-sizing: border-box`, so it no longer spills about 34px past the gate's edges on pages without a global border-box reset.

### Export `resolveManifest`, add `consentSignalDefaults` and HubSpot `consentMapping`

- `@inth/integrations/resolve-manifest` exports `resolveManifest` and `getCompiledManifest`.
- `gtag()` and `googleTagManager()` take `consentSignalDefaults`.
- `hubspot()` takes `consentMapping`, to drop unused categories such as `functionality`.

### Opt out from `PrivacyChoicesLink` when it shows the opt-out right's title

When the link shows a title such as "Do Not Sell or Share My Personal Information", a click now records the opt-out in one step and shows "Request honored". When it shows "Your Privacy Choices", it still opens the settings.

### Defer the consent engine behind the static banner on React SPAs

`@inth/react` now keeps the consent engine unloaded while a build-time static banner is showing, until the visitor interacts or calls a consent API. Accept and Reject apply right away. In CookieBench, first-load added transfer drops from 201 KB to 32 KB.

### Banner categories follow each script's `category`

Built-in vendor mappings no longer add unrequested categories, such as `functionality`, to the banner when a script declares its own `category`. Remote `gtag` adds `analytics-and-marketing`, and remote `hubspot` takes a `category`.

If you use `gtag({ category: 'analytics' })` and rely on Google Ads signals, set `category` to `{ or: ['analytics', 'marketing'] }` so visitors can grant ad storage.

### Stop auto-injecting floating footer links

The web SDKs no longer add a fixed footer link bar to the page. Add your own with `PrivacyChoicesLink`, `createPrivacyChoicesLink()`, `#inth-preferences`, or `openDialog()`.

### Serve translated wording from the in-memory testing transport

`createSessionTestingTransport()` from `@inth/sdk/testing` takes a `languages` option, such as `['en', 'de', 'ar']`, and serves Inth's stock wording in each.

### Faster first load on Vue and Svelte SPAs

- `@inth/svelte` no longer ships its 308 KB testing chunk in production builds.
- `@inth/vue/vite` and `@inth/svelte/vite` prefetch `/v1/consent/init` by default for hosted SPAs.

### Static banners for Vue and Svelte SPAs

`@inth/vue/vite` and `@inth/svelte/vite` now add a build-time static banner to `index.html` for hosted SPAs and defer the consent engine until the visitor interacts. Set `staticBanner: false` to turn it off. This also removes the layout shift on Svelte SPAs.

### Run each script once after Accept on Vue and Svelte static banners

On a Vue or Svelte SPA with the build-time static banner, consent-gated scripts ran twice after a visitor tapped Accept. The consent engine now waits for the tap before it loads scripts, so each one runs once.

## @inth/nuxt@1.0.1

### Load scripts the registry signs with non-expiring signatures

`experimentalScriptRegistry` now verifies Inth's `inth-script-registry-v3` release signatures, which have no `expiresAt` and don't expire. Before, the SDK read them as malformed and loaded those scripts from neither the registry nor the vendor. A build-time manifest snapshot now keeps loading its scripts for as long as it lives. Expiring `inth-script-registry-v2` signatures still verify until they expire.

### Slim the React SPA first-load bundle and fix static-banner tap replay

`@inth/react`'s browser `InthProvider` now uses a dedicated client deferred shell instead of pulling SSR commit, plain-script, and first-paint projection modules into first-load SPA chunks, and `createStandInKernel` drops `xstate-fsm` across all framework adapters. `buildPrefetchScript()` omits unused experiment and journey branches, `afterPriorityImages()` waits for incomplete eager images when a CSR SPA mounts after `window.load` without `fetchpriority="high"`, and Schema 3 build-time static banners now stamp `data-prompt` with `policy.hash` so early taps replay when an app narrows `consentCategories`.

### Trust the `inth` v4 consent cookie on the server

Server renders now honor grants stored in a matching `inth` v4 cookie when no verified state is passed, so returning visitors start allowed scripts from the server HTML before hydration. `readRequestConsent()` also decodes category choices from v4 cookies into `initialRecords.choice.categories`.

### Fix React SPA and script-tag initial load regressions

- Migrated build-time `staticBanner` generation to Schema 3, deferred consent engine loading behind the static banner, and trimmed `inth.js` and `inth.session.js` initial payloads.
- Omitted `x-inth-version` on cross-origin browser manifest and wording `GET` requests to avoid CORS preflights.
- Propagated terminal engine-load failures from `EngineSlot` to React error boundaries, kept the SSR hydration `Suspense` boundary in `DeferredConsentShell`, and exported `@inth/sdk/session-manifest`.

### Update web SDK READMEs with CLI quick start and per-package translation imports

- Added a Quick start section using `npx @inth/cli init` ahead of manual setup steps across `@inth/sdk` and every framework package README.
- Updated translation import examples to use each framework package's `translations/<language>` entry instead of `@inth/sdk/translations`.

## @inth/nuxt@1.0.0

### Inth consent SDK 1.0

First stable release of `@inth/sdk`, `@inth/react`, `@inth/nextjs`, `@inth/tanstack-start`, `@inth/vue`, `@inth/nuxt`, `@inth/svelte`, `@inth/astro`, `@inth/angular`, `@inth/integrations`, and `@inth/node` on the `latest` npm dist-tag.

- **Web SDKs and script tag:** shared consent engine, folding `ConsentBanner`, `PrivacyChoicesLink`, server-resolved first paint, inline manifest wording, IAB TCF 2.4, GPP, and policy-controlled surface appearance (including `appearance.footer`).
- **Integrations and `remoteScripts`:** 70+ consent-gated vendor loaders with Google Consent Mode v2, early inline start for returning visitors, and deferred engine loading.
- **Storage and WebMCP:** single steady-state `inth` cookie and `localStorage` entry (with lazy upgrade from v3 records) and built-in WebMCP consent tools (`webMCP: false` to disable).
- **Server client (`@inth/node`):** consent checks, user linking, and identity tokens for Node.js 20.3+, Vercel Functions, and Cloudflare Workers.

## @inth/nuxt@0.0.0-alpha.0 (alpha)

### First alpha of the Inth consent SDK

`@inth/sdk` and the framework packages publish as `0.0.0-alpha.0` under the `alpha` dist-tag: `@inth/react`, `@inth/nextjs`, `@inth/tanstack-start`, `@inth/vue`, `@inth/nuxt`, `@inth/svelte`, `@inth/astro`, `@inth/angular` and `@inth/integrations`. Install the package for your framework with the tag, such as `npm install @inth/react@alpha`.
