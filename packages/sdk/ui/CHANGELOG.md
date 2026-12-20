## @inth/sdk-ui@1.0.12

### Preserve URL fragments when appending consent query parameters

Cross-origin consent init requests and Google Additional Consent provider list requests now insert query parameters before any `#fragment`, so SDK identity and filter parameters are always sent to the server.

### Speed up repeat server renders with a bundled manifest

On a warm server, `firstPaintForRequest` validates a generated consent snapshot once and reuses the policy table across renders. It still checks expiry and resolves each visitor's consent separately. If the snapshot fails validation, the server requests the runtime manifest.

The generated snapshot and the nested policy data it shares with the server's first-paint result are now read-only. Use `structuredClone()` to copy either value before editing it.

### Wait for language and age changes during startup

If you change the language or age as the first consent policy appears, initialization now waits for the updated policy before reporting success.

### Save early choices on custom Angular banners

Server-rendered Angular apps now record Accept all and Reject all on custom banners even if the consent engine is still loading. If the policy changes before the engine starts, the banner asks again.

### Save choices on late-loading Astro banners

On cached Astro pages, Accept all and Reject all now save the visitor’s choice even when the `<ConsentBannerDeferred />` server island arrives after the consent client starts.

### Fix cache errors when building the browser SDK from source

Parallel builds of the browser SDK now keep separate Rspack caches for each script. This prevents cache write errors during local builds. The published scripts and types are unchanged.

### Verify choices from your own consent UI

The React and Next.js guides show how to use your own banner or button and confirm that the visitor's choice reached the right Inth project.

### Fix React warnings on client-rendered pages

React no longer warns about empty scripts when Next.js or TanStack Start mounts `InthProvider` in the browser. This also fixes the warning for Next.js `deferConsent()` islands. Server-rendered scripts still run before hydration.

React 19.3 also no longer warns about a skipped `use()` call when the consent engine finishes loading.

### Open Privacy settings on the first click after a banner choice

On sites that use the hosted script, visitors can open Privacy settings as soon as they choose Accept all or Reject all. The SDK records the choice once and shows it in the dialog, even if visitors click while the consent engine is still loading.

### Keep Privacy settings open after a banner choice

Visitors can open Privacy settings immediately after choosing Accept all or Reject all. If the banner is still loading, recording that choice no longer closes the settings they just opened.

### Keep interactive banner UI out of Nuxt's initial client bundle

`@inth/nuxt` now separates the first-paint snapshot mapper and session stylesheet helper from the interactive surface controller, settings parts, and English fallback dictionary, and provides a lightweight synchronous first-paint surface stub until the deferred consent engine loads. Standalone privacy links and pre-engine right triggers continue to hydrate without flashing or unmounting, while reducing initial client JavaScript competing with above-the-fold images on mobile.

### Defer live consent session creation on untouched Nuxt pages

`@inth/nuxt` now attaches `serverInitOf(paint)` to per-request server first-paint payloads, opts Vue's manifest contract into `deferOnCleanFirstPaint`, and awaits the runtime's own initial `init` instead of calling `init()` a second time. Untouched eligible pages resolve policy without downloading `session-core`, while first-layer Accept/Reject taps apply synchronously through `commitDeferredFirstPaintTap` and wake the live session in the background to persist the choice, and Customize/toggle/Save actions stage locally until the waking session attaches.

### Reopen privacy settings in React after a reload

In React apps that load the banner on demand, returning visitors can reopen privacy settings from the footer once the consent session is ready. Previously, settings could stay closed if the page skipped the initial prompt.

### Skip repeat downloads of unchanged consent manifests

Server renders now check the ETag of a public runtime manifest before downloading it again. Overlapping requests on one Node.js instance can share the same read. Each render still resolves the visitor's policy separately.

SvelteKit's `loadConsent` keeps reads through `event.fetch` separate because SvelteKit can add visitor headers. Use an absolute project URL to share a public manifest across renders.

If a manifest requires revalidation and the origin cannot confirm the expired copy, the SDK falls back to hosted init. Treat policy data on the server's first paint as read-only.

The SDK still supports manifest runtime level 1. It skips integrations that require a newer runtime.

### Show the privacy settings link before the first choice

Svelte and Vue apps with a static banner now show the policy's settings label while the consent engine is still loading. This fixes an error that prevented Svelte from rendering the link. If a visitor clicks it immediately after Accept all or Reject all, settings open with the choice saved once.

### Run the Nuxt consent route on the Nuxt 5 alpha

On Nuxt 5 with Nitro v3, `@inth/nuxt` built and rendered the banner, but its consent route returned HTTP 500 for `/v1/consent/init`, `/v1/consent/wording` and consent writes. The route now runs on Nuxt 5, and the module's server code no longer needs Nuxt's Nitro v2 compatibility layer, so the `NUXT_B9003` build warning is gone.

Two more things now hold on Nuxt 5: a runtime override of `NUXT_PUBLIC_INTH_ROUTE_PREFIX` or `NUXT_PUBLIC_INTH_MODE_TYPE` no longer reaches the browser, and a `projectUrl` that names a route of your own app is read in-process during the server render.

Nuxt 3 and 4 run the same server code as before. `@inth/nuxt` accepts Nuxt 5 prereleases as a peer and now installs `@nuxt/kit` 4.6 or later, which also works in a Nuxt 3 app.

### Load less JavaScript when a Nuxt page opens

`@inth/nuxt` defers more of the consent UI and removes duplicate data from server-rendered pages. After priority images load, the browser gets a frame to paint them before the consent engine starts loading. You can still use the built-in components by name in dynamic templates.

### Show the React toolbar in Vite production builds

Vite production builds that use `ConsentBannerTriggerToolbar` could load the toolbar before React DOM and leave the page blank. The React manifest plugin now keeps the React DOM entry available to both the app and the toolbar.

### Fix PostCSS warnings in Nuxt production builds

Nuxt 4.5 can now minify the consent dialog stylesheet without warnings. The mobile footer keeps its default spacing, custom padding and safe-area inset.

## @inth/sdk-ui@1.0.11

### Keep form input when importing the React banner from a subpath

Pages that import `ConsentBanner` from `@inth/react/consent-banner` or `@inth/react/components/consent-banner` now keep the server-rendered banner and any text visitors enter before hydration.

## @inth/sdk-ui@1.0.10

### See which SDK started consent

Open the Network tab in your browser and select `/v1/consent/init`. Cross-origin requests now include the package and version in `sdk` and the integration mode in `mode`. These query parameters keep the GET free of extra CORS preflights. Same-origin and server requests carry the same details in the `x-inth-sdk` request header.

When an SDK proxy forwards init, the header identifies the server adapter. A manifest fallback reports `manifest`. The Node client sends the header on its existing server requests.

### Keep form input when React and Next.js hydrate a page

`InthProvider` now preserves IDs generated by `useId()` during hydration. React also keeps the server-rendered consent banner while the engine loads. This prevents hydration errors that could clear text a visitor had already entered.

## @inth/sdk-ui@1.0.9

### Speed up consent checks on sites with many services

The web SDK now spends less time reading saved consent on return visits. It also checks individual service permissions faster when visitors change their choices.

### Hide the HTML privacy link when visitors have no choices

The browser SDK now hides `data-inth-privacy-choices` links when visitors have no settings to change or rights to exercise. Notices and signal status stay visible when required. Visitors can still reopen settings after accepting or rejecting consent.

### Test another region in hosted mode

DevTools now sends your country and region to the hosted consent service when you choose **Apply and refresh**. **Clear overrides** restores automatic detection. The same fix applies to country and region overrides set in code.

### Change an opt-out and delay Google tags

The HTML and JavaScript guides now explain how visitors can change an opt-out in the preference dialog and how to keep Analytics and Ads off until each has permission.

### Choose the privacy link icon by region

The footer link follows the icon set in the regional policy. Changing the icon keeps the same label and click action. Required marks still appear. The HTML link stays hidden when there are no choices to open.

## @inth/sdk-ui@1.0.8

### Resume queued consent after a reload

A page opened during a retry delay now wakes when the saved delay expires. Going online rechecks queued choices without bypassing the delay.

### Use the localized privacy settings label

When a policy offers settings without a right to name, the link uses the policy’s settings label on first paint and after hydration. In React, the footer icon now lines up with the text even when the page has no banner or dialog.

### Check GPC against the published policy

The consent guide explains how to verify a California sale and sharing opt-out, its confirmation step, and policies without a signal binding.

### Install Inth in Angular and Solid apps

`@inth/angular` and `@inth/solid` are now stable. Both include a consent banner, IAB preferences, consent gates, a widget, a draggable trigger and a Privacy Choices link with the Choicemark icon. The quickstarts cover manual setup and setup with a coding agent.

- **[Angular 20–22](https://inth.com/docs/sdk/angular/quickstart)** uses standalone components and signals. Run `addFirstPaint()` from `@inth/angular/first-paint` after `ng build` to show the banner before a client-rendered app starts. Consent gates that specify a vendor require both category and vendor consent.
- **[Solid 2](https://inth.com/docs/sdk/solid/quickstart)** requires Node.js 22.12 or later. Use `consentManifest()` from `@inth/solid/vite` for a first-paint banner or `toSolidFirstPaint` from `@inth/solid/server` with `renderToString`. SolidStart and streaming remain unsupported.
- **Astro** now accepts `@inth/solid` as an optional peer for Solid islands. Prerendered banners remember early choices if the prompt still matches. After a failed download, visitors can open settings without applying an earlier Accept.

**Other web SDK fixes**

- IAB preferences translate retention periods and vendor counts. Angular and Svelte hide the consent switch when publisher restrictions remove all consent purposes. Visitors can still object to legitimate interest.
- Preferences opens settings and asks your app to close the opt-out confirmation. If you control `open`, set it to `false` on `onClose` in React or Solid, `onclose` in Svelte, `close` in Vue or `openChange(false)` in Angular. Done now calls `onClose` in React and Solid.
- In React, Solid and Svelte, arrow keys follow the orientation of `Tabs.List` even when it differs from `Tabs.Root`.

### Start consent sessions when the browser blocks cookies

In a sandboxed iframe or a browser that denies cookie access, the web SDK now starts the consent session without reading a saved choice from cookies. A blocked read grants no permissions. Custom cookie adapters keep their existing error handling.

## @inth/sdk-ui@1.0.7

### SHA-384 Subresource Integrity on every companion script loaded by `inth.js`

Every companion file loaded dynamically by `inth.js`, `inth.hosted.js`, `inth.engine.js`, `inth.iab.js`, and `inth.headless.js` (`inth.engine.js`, `inth.session.js`, `inth.manifests.js`, `inth.agent.js`, and container style packs `inth.card.js`, `inth.strip.js`, `inth.pill.js`, `inth.drawer.js`) now carries its build-time SHA-384 `integrity` hash and `crossorigin="anonymous"`.

Sites that pin `inth.js` with Subresource Integrity now verify every transitive script loaded by the runtime through the browser's native SRI check. Preload links for `inth.session.js` include matching `integrity` and `crossorigin="anonymous"` attributes so browsers reuse the preloaded response. Self-hosted mirrors serving companion scripts cross-origin must serve the unmodified release files with `Access-Control-Allow-Origin` headers (your Inth project URL, jsDelivr, and unpkg already do).

### Outlined primary buttons use one blue in dark mode

In dark mode, an outlined primary button, such as Customize, drew its border in the darker primary blue and its label in the lighter primary text blue. The border now uses the label colour, so both read as one blue with 8.97:1 contrast on the default dark surface. Light mode does not change. If you set `--button-primary-text` or `--inth-primary-text`, the border follows it.

### Remove the grey border from filled and ghost buttons

Filled and ghost buttons no longer draw a grey 1px border. Before, every button drew its border in `--inth-border`, so a filled button had a grey rim around its fill and a ghost button had a grey outline. The border is now transparent on these buttons. It keeps its 1px width, so filled, ghost and outlined buttons stay the same height.

A site that sets `--button-border-color` still gets that colour on every button. Outlined and lighter buttons do not change. In forced-colours mode every button still shows a border.

### Keep Reject and Accept in place when Customize opens

The consent prompt's footer buttons now keep one order on every surface. Reject and Accept no longer swap sides when a visitor opens Customize.

- On a wide card, bar or top or bottom drawer, the settings footer reads `Save choices … Reject all · Accept all`, the same layout as the first layer's `Customize … Reject all · Accept all`. Tab order follows: Save, Reject, Accept. The preference widget's footer uses the same order.
- A bar stacked at 720px or narrower, and a pill at 600px or narrower, put Reject and Accept on the first row, half each, with Customize full width below. Before, all three shared one row.
- On a phone, and in a start or end drawer, Reject and Accept share the first row and Save choices or Customize takes the full row below, as before.

### Policy links tell screen readers that they open a new tab

The Privacy Policy, Cookie Policy and Terms of Service links open in a new tab by default. Screen readers now hear "Privacy Policy (opens in a new tab)" instead of "Privacy Policy," and the link looks the same: no icon, and the comma between links stays where it was. A link you set to `target: '_self'` reads as before, with no cue.

The phrase is the `common.opensInNewTab` translation, the same one the "Consent by" tag uses. It covers the banner, the first-paint banner, the preferences dialog footer and the IAB banner in every web SDK.

### Readable links and outlined labels with a light brand color

A light brand color, such as `#F5C400` yellow, `#F97316` orange or `#22C55E` green, no longer turns links and outlined button labels into text that reads below 4.5:1 on a white card. Before, `#F5C400` links read at 1.64:1.

A theme that sets `colors.primary` without `colors.primaryText` now gets link and label text in the same hue, darker on a light surface and lighter on a dark one, until it reads at 4.5:1 or more. This applies in light and dark mode. A policy's light palette does the same when its `button` color is too light to read as text. Filled buttons keep the brand color and their black or white label.

A `colors.primaryText` you set still wins. A stylesheet that sets only `--inth-primary` is unchanged: set `--inth-primary-text` too when that color is light.

### Keep the shadow on outlined buttons when you hover them

Outlined (`stroke`) buttons now keep their drop shadow on hover, in light and dark mode. Before, hover removed the shadow from primary and neutral outlined buttons, and neutral buttons also lost their inner ring. Hover still adds the 10% tint, and the focus ring still replaces the shadow when a focused button is hovered.

A site that sets `--button-shadow-primary-hover` or `--button-shadow-primary-hover-dark` still replaces the primary hover shadow. When neither is set, hover uses the resting shadow.

### Give the bar and the Pill one button layout on every phone

On a screen up to 640px wide, the inset bar, the flush bar and the Pill now put Reject and Accept on one row and Customize below them, as the card's phone footer does. Before, they chose by their own width, so phones a few pixels apart got different layouts: at 375px the flush bar kept all three buttons on one row while the inset bar and the Pill stacked them, and at 390px only the Pill stacked. A bar or Pill in a container 360px wide or narrower, or at 400% zoom, still stacks. Desktop keeps its one-row bar.

### Keep filled buttons on brand when hovered

When a policy sets its own button colour (`light.button` or `dark.button`), filled buttons now hover to that colour mixed 10% toward black. Before, they turned the stock blue (`#1D4ED8` in light mode, `#2557C7` in dark mode). A `--inth-primary-hover` custom property or a `colors.primaryHover` theme token set by the site still wins, and pages without a policy palette keep the stock hover colours.

### Keep the primary button hover on brand when a theme sets only `primary`

A theme that set `colors.primary` (or `dark.primary`, or `--inth-primary` in CSS) without a hover colour turned filled primary buttons stock blue on hover. With a light brand colour such as `#F5C400`, the black label on that blue fell to 3.13:1 contrast.

The hover colour now follows `primary`: it is `primary` with 10% black mixed in, so `#B4441F` hovers to `#A23D1C` and `#F5C400` to about `#DCB000`. Dark mode derives its hover from `dark.primary` when you set one. A `primaryHover` or `--inth-primary-hover` you set still wins.

The stock theme's hover is now derived the same way in the stylesheet. Without a theme, the light hover shifts from `#1D4ED8` to about `#2159D4` and the dark hover from `#2557C7` to about `#2A5CC9`. White labels stay above 6:1 on both.

### Translate the close button label on the React IAB banner

The close button on the React IAB banner was always named "Close", whatever the banner's language. Screen readers now hear the active language's `common.close` text, such as "Schließen" in German or "Fermer" in French. The other web adapters already did this.

### Keep switch thumbs inside their tracks in right-to-left copy on older browsers

In Arabic, Hebrew, Persian and other right-to-left languages, a checked switch's thumb slid about 14px outside its track on Chrome and Edge before 120 and Safari before 16.4. The same browsers also put the dialog's segmented-control thumb outside the control and left end-pointing chevrons unmirrored. The right-to-left rules used `:dir(rtl)`, which those browsers skip, so the left-to-right offset applied.

These parts now read their direction from the nearest `dir` attribute. An English dialog on a page with `<html dir="rtl">` still moves its thumbs to the right. Current browsers render the same as before.

### Save in preferences follows the policy's button style

When a policy sets a button style (`filled`, `outlined` or `ghost`), or sets only Accept emphasis, Save in preferences now matches Reject all and Accept all. It used to stay outlined, so the main action on the settings layer looked weaker than the buttons beside it. A site's own `consentActions.primary` or `consentActions.default` still wins over the policy, field by field.

### Paint the Vue and Svelte static banner in the policy's appearance

The banner that `consentManifest()` puts in a Vue or Svelte app's `index.html` now uses the policy's `appearance` on first paint: its button style and emphasis, its light and dark colours, and its radii. Before, it painted in the stock style and changed when the app loaded.

A `theme` you set in your app's code, such as `theme.consentActions`, still applies when the app loads, because the build does not run your app's code.

### Legal links in the `inth.js` banner keep their `target` and `rel`

The banner that `inth.js` shows before the full SDK loads opened every legal link in a new tab with `rel="noopener noreferrer"`. It now uses each link's own `target` and `rel`, as the other banners do. A link with `target: '_self'` opens in the same tab. A link without a `target` still opens in a new tab with `rel="noopener noreferrer"`.

## @inth/sdk-ui@1.0.6

### Read the body text of a blocking banner when it opens

When a consent banner blocks the page until a choice, screen readers now read its body text after its title. Before, they announced only the title, such as "Your privacy choices, dialog", and stopped.

The banner's dialog now points `aria-describedby` at its description. This applies to every web adapter (React, Vue, Svelte, Angular, Solid, Astro and the script-tag SDK) and to the first-paint banner that `@inth/vue/vite` and `@inth/svelte/vite` build into `index.html`. A banner that does not block the page is unchanged, and a blocking banner with no body text gets no description.

### The "Consent by" tag tells screen readers that it opens a new tab

The "Consent by [Inth]" tag opens inth.com in a new tab. Screen readers now hear "Consent by Inth (opens in a new tab)" instead of "Consent by Inth", with no visual change to the tag.

The phrase is the new `common.opensInNewTab` translation, in every built-in language. Custom translation bundles that leave it out fall back to English.

### Category switches line up with the category name

In the preference list, each category's switch now sits level with the first line of the category name. Before, it sat about 2.5px low. "Always on" and the advertising row's On / Off moved up by about 1px to match. They stay level when a description wraps to more lines, at any zoom, and when a theme sets `--inth-font-size-sm`.

The smaller switches in the vendor table do not change.

### Set the "Consent by" tag in 12px text

The tag above the banner set its text at 11px on a desktop and 10px on a phone. It is now 12px on both, and stays at least 12px when a theme makes `typography.fontSize.sm` smaller. The INTH mark beside it is 15px on a phone too, as on a desktop.

### Round the "Consent by" tag to match the buttons

The "Consent by" tag above the consent card, banner and drawer now takes its corners from the button radius, up to a full pill. With `buttonRadius: 16` or Full, or a theme `--inth-radius-md` above 13px, the tag used to keep 8px corners beside pill buttons. It now becomes a pill too.

At the stock 10px button radius, the tag's corners move from 8px to 10px to match the buttons. Rows in the preferences dialog and the IAB dialog keep their 8px cap.

### One size for the notice sentence on every surface

The notice sentence now renders at `--inth-font-size-sm` (14px by default) on a 20px line on the bar, the pill and the card. Before, the bar showed it at 13.5px and the pill at 13px, so opening Customize changed its size. If you set `--consent-banner-line-height`, the sentence now uses it on every surface.

Category descriptions in the preference list are now 12px on an 18px line, still smaller than the category name. Before, they were 12.5px.

### Ensure dark policy brand text colour meets 4.5:1 contrast

When a policy defines a dark palette whose button colour has less than 4.5:1 contrast against its dark surface (for example `#2F66DF` on `#121212` at 3.65:1), the web SDK now keeps the brand hue and lightens `--_p-primary-text` / `dark.primaryText` until contrast reaches at least 4.5:1, while leaving the filled button colour (`--_p-primary`) and its label (`--_p-text-on-primary`) unchanged. Dark button colours that already pass 4.5:1 are kept as written.

### Fix dark mode filled primary button hover contrast

Changed the default dark mode `--inth-primary-hover` token from `#4f83f1` (3.59:1 with white text) to `#2557c7` (6.43:1 with white text) so hovered filled primary buttons meet WCAG AA 4.5:1 contrast.

### Region-aware privacy links on plain HTML sites with `data-inth-privacy-choices`

Script-tag and plain HTML sites can now get the same region-aware footer link that `PrivacyChoicesLink` gives framework apps. Add `data-inth-privacy-choices` to a link or button:

```html
<a href="#inth-preferences" data-inth-privacy-choices>Your Privacy Choices</a>
```

Once the visitor's policy resolves, Inth updates the element in place and keeps its tag and CSS classes:

- Under California and other US opt-out policies, the label changes to the opt-out right, such as **Do Not Sell or Share My Personal Information**, with the CPPA opt-out icon. A click records the opt-out without opening the dialog and shows **Request honored** beside the link.
- Everywhere else, the link reads **Your Privacy Choices** in the visitor's language, shows the choicemark, and opens the preference dialog.
- The link hides while an external consent source owns consent.

Add `data-inth-no-style` to style the icon from your own CSS. Links added after page load update too. `inth.js` loads the extra code only when the page has one of these links.

`@inth/sdk`, `@inth/sdk/hosted` and `@inth/sdk/headless` export the attribute name as `PRIVACY_CHOICES_ATTRIBUTE`.

### Remove browser default button fill from ghost buttons

Ghost buttons (`data-mode="ghost"`) now explicitly set `background-color: transparent` at rest for primary, neutral, and secondary variants so browsers no longer paint their default grey `<button>` fill behind ghost labels in light or dark mode.

### Read the IAB banner's description when it opens as a dialog

When the IAB TCF banner blocks the page, or a visitor reopens it from the privacy choices link, screen readers now read its description after the title: "We and our N partners store and/or access information…". Before, they read only "Privacy Settings, dialog" and stopped.

The dialog's description is that one paragraph. The purpose list and the legitimate interest note are not part of it. A banner that does not block the page is unchanged. This applies to every web package.

### Match IAB TCF storage disclosure and cookie lifetime to policy consentMax

The IAB TCF preference-center footer notice (`iab.preferenceCenter.footer.consentStorage`) now uses a `{days}` placeholder across all 53 locales and fills it from the resolved policy's `consentMax` duration in whole days (for example, 365 days for `P365D` or 180 days for `P180D`) across React, Vue, Svelte, Solid, Angular, Astro, and browser UIs, falling back to 395 days only when the policy sets no `consentMax`.

`writeStoredTCString`, `syncStoredAdditionalConsent`, and `createCMPApi`'s `saveToStorage` now cap the `euconsent-v2` and `addtl_consent` cookie `max-age` at the same policy `consentMax` duration, keeping 395 days only when no `consentMax` is set.

### Show all IAB TCF purposes, stacks, and special features on the first layer

Stock IAB TCF web banners across React, Next.js, TanStack Start, Vue, Nuxt, Svelte, Solid, Angular, Astro, and `@inth/sdk` now pass `maxItems: Number.POSITIVE_INFINITY` to `resolveIABBannerSummary`, so every declared purpose (or stack) and every special feature in use is disclosed on the initial layer without hiding items behind a "+N more" chip.

### Keep the consent banner clear of the notch on a landscape phone

On a phone held sideways, with `viewport-fit=cover` in the page's viewport tag, the Card, Banner, Pill and Drawer now stay clear of the notch, the rounded corners and the home indicator. Before, they kept their desktop offsets, so their edges and buttons sat under the notch.

The centred Card also clears the home indicator again, and the start and end Drawers clear the top and bottom of the screen. A flush Banner or Drawer still runs its background to the screen edge, and only its content moves in. Desktop layouts and pages without `viewport-fit=cover` do not change.

### Translate the last fixed labels in the IAB preference panel

The IAB TCF banner and preference panel no longer show English to visitors in other languages. These labels now follow the active language in React, Vue, Svelte, Solid and Angular:

- "Always on" on locked purposes and in the essential functions header
- The empty vendor search, which now reads "No vendors found matching …" and names the search term
- The accessible name of each vendor and Google ad tech provider switch ("Consent for …")
- The fallback names of a purpose or data category the vendor list does not describe
- The message and Retry button shown when the preference panel fails to load (React)

Every built-in language has the new copy. If you pass your own IAB translations, you can override these keys: `iab.common.alwaysOn`, `iab.common.loadError`, `iab.common.retry`, and `iab.preferenceCenter.vendorList.consentFor`, `purposeFallback`, `dataCategoryFallback` and `noVendorsFound`.

### Show "Consent by" in the banner's language from first paint

The "Consent by" tag above the banner was always in English before the app loaded. On a German site it read "Consent by", then changed to "Einwilligung durch" when the app loaded. The tag now uses the banner's language from the first frame in:

- the static banner that `@inth/vue/vite` and `@inth/svelte/vite` build into `index.html`
- the first banner `inth.js` draws
- the banner from `@inth/sdk` without a framework, which `inth.js` hands over to

In right-to-left languages, such as Arabic and Hebrew, the tag is now right to left, as it is when the app has loaded. A language with no bundled translation keeps "Consent by".

`inth.js` now holds the tag's words for each bundled language. This adds about 1.3 kB gzip.

### Fall back to stock English when a wording pack omits a slot

When a published wording pack does not include a slot expected by a newer SDK version (such as a button label or panel string like `status.always-on`), `createSurfaceText` and the static first-paint banner now fall back to stock English tagged `lang="en"` instead of rendering blank buttons or empty labels. The console error is preserved and now notes the English fallback. Rows explicitly sent empty by a wording pack stay empty, and missing notice carriers still refuse delivery.

### Put Customize below Reject and Accept on a narrow bar or pill

When a bar or pill is 360px wide or less, its buttons stack. Reject all and Accept all now share the first row and Customize takes the row below, as on the card's phone footer. Before, Customize sat on top. A notice keeps its link before OK.

### Render Notice at Collection and GPC signal status beside `PrivacyChoicesLink`

`PrivacyChoicesLink` (and `createPrivacyChoicesLink` in `@inth/sdk`) now renders the policy's **Notice at Collection** link and signal-status line (such as **Opt-Out Request Honored** under Global Privacy Control) beside the button when the active policy requires them, without re-introducing an auto-injected floating bar. The Notice at Collection link mounts the `noticeAtCollection` carrier so seeing it in the footer delivers the notice and lets opt-out categories run without an extra OK banner.

Each web SDK also exports a standalone `NoticeAtCollectionLink` component (`<inth-notice-at-collection-link>` in Angular, `createNoticeAtCollectionLink` in `@inth/sdk`) for sites that want to place the Notice at Collection link separately.

### Open optional categories after a notice banner with settings-layer objections

Under opt-out policies with a first-layer notice and objection switches in settings (such as Canada outside Quebec and Asia-Pacific notice & opt-out), optional categories stayed blocked with `objection-route-undelivered` even after the visitor saw or acknowledged the notice. Seeing or acknowledging a first-layer notice that provides a Customize link to those settings-layer objection switches now delivers their objection routes so optional categories run until the visitor objects.

### Draw outlined primary buttons with one primary-colour border

An outlined (`stroke`) primary button now draws its 1px border in the primary colour. Before, it kept the grey base border and drew a 1px primary-colour ring inside it, so the edge looked like a blue outline with a grey halo. The button keeps the same size, and the focus ring and the forced-colours outline do not change.

A site that sets `--button-shadow-primary` or `--button-shadow-primary-dark` still replaces the button's shadow. The default value no longer includes the inset ring.

### Ease the Pill's width when Customize opens and folds back

On screens wider than 640px, pressing Customize on the Pill narrowed it from 820px to 580px in a single frame, and folding back widened it the same way. The width now eases between the two over the same timing as the card's grow animation. With `prefers-reduced-motion: reduce` or `disableAnimation`, the width still changes at once.

### Tint the footer band from a policy's own surface colour

When a policy appearance sets its own surface colour, the footer band under the buttons now takes a 3% step from that surface toward the policy's text colour. Before, it kept the stock grey (`#FAFAFA` light, `#1A1A1A` dark), which showed as a white strip under a cream card or a darker strip under a dark one. The same token draws the rings on neutral outlined buttons and the hover on accordion, switch and preference rows, so those follow the policy too.

Pages without a policy palette keep the stock colours. A site's own `--inth-surface-hover` or `colors.surfaceHover` still wins, and a site `--inth-surface` or `--inth-text` moves the band with it.

### Keep the policy's button style on actions that are not primary

When a site's theme set `consentActions.primary.mode` or `.variant`, the web SDK dropped the policy's value for that field on every action. Reject all and Accept all, which are not primary on the prompt, then fell back to the stock outlined look instead of the policy's button style.

The site's `primary` look now replaces the policy's look only on the actions the policy marks primary. Other actions keep the policy's `buttonStyle` and `emphasis`. A value you set in code for one action (`consentActions.accept`) or for every action (`consentActions.default`) still wins over the policy everywhere.

### Fit start and end drawers to their content

Start and end drawers are now as tall as their content and sit on the bottom edge of the screen. Before, they filled the full screen height and left empty space between the last category and the buttons. A long list still stops at the screen height and scrolls.

The "Consent by" tag now sits 8px above the drawer, aligned to its end, as on every other placement. It no longer floats inside the drawer over the list. A flush start or end drawer also draws its hairline border on the top edge, which now faces the page.

### Keep the slim bar on touch tablets and laptops

On a touch screen wider than 640px, such as a tablet in landscape or a touch laptop, the bar and the Pill keep their 32px one-line buttons. They no longer grow to 44px. Phones still get 44px touch targets, as the card's footer does.

### Show the policy links in the Vue and Svelte first-paint banner

The banner that `@inth/vue/vite` and `@inth/svelte/vite` build into `index.html` now shows the same policy links as the banner the app mounts: Privacy Policy and Cookie Policy on a Card or Drawer, and Privacy Policy on a Banner or Pill. Before, the links appeared only once the app loaded, so the text reflowed and the banner grew.

The build reads the link URLs from your project's consent settings. Links you pass only in app code, through the `legalLinks` option, still appear once the app mounts.

### Translate 13 previously English-only stock wording slots

All 13 unlocked user-visible stock wording slots (`status.exercised`, `control.opt-back-in`, `confirm.opt-back-in`, `confirm.opt-back-in.yes`, `note.needs-guardian`, `note.stale-view`, `note.right-exercised`, `note.prohibited`, `links.label`, `dialog.heading.rights`, `dialog.heading.choices`, `announce.saved`, and `announce.rejected`) now map to `@inth/sdk-translations` keys and ship machine-translated text across all 52 non-English stock languages in `STOCK_TRANSLATIONS`.

### Give every consent surface the same shadow

The Card, Pill, Banner and Drawer now share one three-layer shadow. The Card used a single faint layer before, which almost disappeared in dark mode. A flush Banner or Drawer casts the same layers toward the page: up from the bottom edge, down from the top, and sideways from a side drawer.

`--consent-card-shadow`, `--consent-pill-shadow`, `--consent-bar-shadow`, `--consent-drawer-shadow` and the classic `--consent-banner-shadow` and `--consent-banner-shadow-dark` still override it. The reopened settings dialog, the content gate and the trigger keep `--inth-shadow-lg`.

### The category list takes its height from the screen

When a visitor opens Customize on the Card, Banner, Pill, or top or bottom Drawer, the category list now grows to fit the screen. The old fixed limits were 360px for the Card and Pill and 400px for the Banner and Drawer, a little less on phones. On a 1440×900 window, the Card used to scroll its five categories behind a fade with plenty of room left above it. Now it shows all five.

On a short screen the list still scrolls, and the head and footer stay on screen. The Banner, Pill and Drawer also keep a 12–16px gap from the opposite edge of the viewport, so their tag no longer touches it.

`--consent-card-panel-height`, `--consent-bar-panel-height`, `--consent-pill-panel-height`, `--consent-drawer-panel-height` and `--consent-drawer-details-height` (above 640px) still cap the list when you set them.

## @inth/sdk-ui@1.0.5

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

## @inth/sdk-ui@1.0.4

### Follow the page's colour scheme by default in `inth.js`

When `ui.colorScheme` is unset (or `null`), `inth.js` now follows the page's colour scheme instead of switching to dark mode from the visitor's OS preference. It reads explicit theme classes (`.dark`, `.inth-dark`, `.light`) and attributes (`data-theme`, `data-color-scheme`, `data-bs-theme`, `data-mode`) on `<html>` and `<body>`, computed CSS `color-scheme`, and painted page background luminance, defaulting to light on an unstyled canvas. Pass `ui: { colorScheme: 'system' }` to follow `prefers-color-scheme` directly.

### Follow the page's colour scheme by default across all web SDKs

- Shared page colour-scheme detection (`watchPageColorScheme` / `resolvePageDarkMode`) now lives in `@inth/sdk/ui/utils/color-scheme` and powers `setupColorScheme(undefined)` across React, Next.js, TanStack Start, Vue, Nuxt, Svelte, Solid, Angular, Astro, and `inth.js`.
- Sites that use `data-theme`, `data-color-scheme`, `data-bs-theme`, `data-mode`, CSS `color-scheme`, or a dark `<body>`/`<html>` background are now detected automatically alongside `.dark`.
- `@inth/astro` no longer defaults `colorScheme` to `'system'`; leaving `colorScheme` unset follows the page's colour scheme instead of flipping light sites to dark mode under OS dark mode. Pass `colorScheme: 'system'` to follow `prefers-color-scheme` directly.

## @inth/sdk-ui@1.0.3

### Keep a static-banner choice made just before a reload

On a Vue, Svelte, React or Astro site with the build-time static banner, a visitor who tapped Accept or Reject and reloaded within about two seconds could get the banner back with no choice saved. This happened mostly on slow phones. The choice was still in storage, waiting to be saved, but the static banner didn't check there. Now it does: the banner steps aside and the consent engine loads at once and applies the choice. Rebuild your site to pick up the change, because the check runs in the inline script the build writes into your HTML.

### Split the script tag into a thin boot shell and per-container packs

`inth.js` and `inth.hosted.js` now ship as a 15.4 KiB brotli boot shell with separate per-container stylesheets (`inth.card.js`, `inth.strip.js`, `inth.pill.js`, and `inth.drawer.js`), moving the full consent engine into `inth.engine.js` to load on demand when a visitor interacts, opens Customize, or hits a feature outside the stock first-layer choice banner. Returning visitors resolve synchronously from `localStorage` with zero network requests, and the shell consumes pre-attached init data and prepended container parts so a single script response can render the first-layer prompt.

## @inth/sdk-ui@1.0.2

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

## @inth/sdk-ui@1.0.1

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

## @inth/sdk-ui@1.0.0

### Inth consent SDK 1.0

First stable release of `@inth/sdk`, `@inth/react`, `@inth/nextjs`, `@inth/tanstack-start`, `@inth/vue`, `@inth/nuxt`, `@inth/svelte`, `@inth/astro`, `@inth/angular`, `@inth/integrations`, and `@inth/node` on the `latest` npm dist-tag.

- **Web SDKs and script tag:** shared consent engine, folding `ConsentBanner`, `PrivacyChoicesLink`, server-resolved first paint, inline manifest wording, IAB TCF 2.4, GPP, and policy-controlled surface appearance (including `appearance.footer`).
- **Integrations and `remoteScripts`:** 70+ consent-gated vendor loaders with Google Consent Mode v2, early inline start for returning visitors, and deferred engine loading.
- **Storage and WebMCP:** single steady-state `inth` cookie and `localStorage` entry (with lazy upgrade from v3 records) and built-in WebMCP consent tools (`webMCP: false` to disable).
- **Server client (`@inth/node`):** consent checks, user linking, and identity tokens for Node.js 20.3+, Vercel Functions, and Cloudflare Workers.

## @c15t/ui@3.0.2-canary.0 (canary)

### Yiddish and other right-to-left languages render right to left

Banners, dialogs and preference centers now set `dir="rtl"` for Yiddish
(`yi`), Central Kurdish (`ckb`), Uyghur (`ug`), Syriac (`syr`) and N'Ko
(`nqo`), and for the older codes `iw` (Hebrew) and `ji` (Yiddish). They
rendered left to right before.

A script subtag now decides the direction over the language: `ku-Arab`,
`pa-Arab` and `az-Arab` are right to left, and `sd-Deva` is left to right.

Plain `ku` is now left to right. It usually means Kurmanji, which uses
Latin script. For Sorani, use `ckb` or `ku-Arab`.

### Rewrite npm descriptions for search

npm search scores a phrase in the description far above the same words in
keywords or the README. Each package description now names the phrases
people search for that package: "cookie banner", "cookie consent manager",
"consent management platform" and "Google Consent Mode v2" on `c15t`,
"React cookie banner" on `@c15t/react`, "Vue cookie consent" on `@c15t/vue`,
and so on. `c15t` keeps "The open standard for cookie banners". Supporting
packages describe their role in c15t instead of repeating the main
package's phrases. Keyword lists are shorter. No code changes.

## @c15t/ui@3.0.1

### Clearer npm descriptions and keywords

Each package's npm description now says what it does in the words people
search for, such as cookie consent, cookie banner, GDPR, Google Consent Mode v2
and IAB TCF. Keywords add common search terms while preserving existing
framework, brand and integration terms. The schema and UI packages now link
to their directories in the repository. Framework, browser and core READMEs
now explain how consent policies handle GDPR and other privacy laws before
the setup instructions.

### The preference dialog scrolls with your CSS

Visitors can scroll to every category and vendor in the preference dialog
again. Before this fix, the category list did not scroll with some app CSS.
The cause was `overflow: hidden` on the category list or on a category row,
for example to clip them to rounded corners. On a phone, a category with
vendors then went past the bottom of the dialog. The visitor could not scroll
to the rest.

## @c15t/ui@3.0.1-canary.0 (canary)

### The preference dialog scrolls with your CSS

Visitors can scroll to every category and vendor in the preference dialog
again. Before this fix, the category list did not scroll with some app CSS.
The cause was `overflow: hidden` on the category list or on a category row,
for example to clip them to rounded corners. On a phone, a category with
vendors then went past the bottom of the dialog. The visitor could not scroll
to the rest.

## @c15t/ui@3.0.0

### c15t v3

c15t v3 is stable and published under the `latest` tag. See the
[3.0.0 changelog](https://c15t.com/changelog/3.0.0) for new features, breaking
changes and upgrade guides.

## @c15t/ui@3.0.0-alpha.12 (alpha)

### Let clicks through the banner's empty space and lower its z-index

A non-blocking banner no longer swallows clicks outside its card. The padding around a floating card and the strip beside the "Secured by" tag on a bar were part of the banner's fixed box, so page links and buttons under them did nothing. Clicks there now reach the page. The card and tag still take clicks, and a blocking banner still catches all of them.

Set `--consent-banner-z-index` and `--consent-banner-overlay-z-index` to put a navbar, drawer or chat widget above the banner. The IAB banner takes `--iab-consent-banner-z-index` and `--iab-consent-banner-overlay-z-index`. Defaults are unchanged.

A top bar now pads its card by `env(safe-area-inset-top)`, as a bottom bar already did for the bottom inset, so its content clears the notch on pages that set `viewport-fit=cover`.

## @c15t/ui@3.0.0-alpha.11 (alpha)

### Ship the first-paint CSS once on Next.js pages

Next.js pages no longer ship the banner's first-paint CSS twice. The server already renders it into the HTML, so `withConsentManifest` now points browser bundles at a deferred copy that loads only when the banner, trigger or `ConsentGate` first renders in the browser. That takes 9 to 10 KB gzip off first-load JavaScript. FCP and LCP are unchanged.

## @c15t/ui@3.0.0-alpha.10 (alpha)

### Stop c15t's stylesheet holding back the first paint

The stylesheet apps imported for c15t was linked from `<head>`, and the
browser painted nothing until it downloaded. On a throttled phone, a Next.js
page with a banner first painted at about 650 ms instead of 370 ms. Now the
stock surfaces bring their own styles, and no c15t stylesheet request comes
before the first paint.

- **React, Next.js and TanStack Start.** `ConsentBanner`,
  `ConsentDialogTrigger`, `ConsentGate`, `ConsentDialog` and `ConsentWidget`
  render the c15t rules they use as `<style>` elements. A server-rendered
  banner puts them in the HTML. The dialog's rules ship with the dialog's
  code. React 19 moves them into `<head>` and renders each once; with the
  provider's `nonce`, or in React 18, they render next to the surface and
  carry the nonce.
  `IABConsentBanner` and `IABConsentDialog` deliver their IAB rules the same
  way, including the shared styles a standalone dialog needs.
  Streamed React IAB banners wait for their complete markup before becoming
  visible, so the centered card does not shift while its content arrives.
- **Svelte and SvelteKit.** The surfaces add their rules to `<head>` in the
  browser. On a server-rendered SvelteKit page, `c15tHandle` writes the
  banner's rules into the HTML.
  IAB banners and dialogs also deliver their own styles.
- **Astro.** The integration no longer adds `c15t/astro/styles.css` to every
  page. `<ConsentScript />`, or the banner on a layout without it, inlines the
  first-paint rules, including IAB when configured, and Astro's CSP config gets their hash. The dialog's
  rules load when a dialog first opens. A site on Tailwind CSS 3 keeps the
  linked stylesheet, which its PostCSS build has to process.

Remove the `styles.css` import from your app. If you keep it, the page looks
the same, but the stylesheet still holds the first paint and its rules load
twice. To keep importing it, for Tailwind CSS 3 or a named cascade layer, set the new
`styles: false` option on the provider (`ConsentRoot`'s `options` in Next.js
and TanStack Start). A nonce-based `style-src` needs the provider's `nonce`,
or `styles: false`.

`@c15t/ui` adds `@c15t/ui/styles/sheets/first-paint`, `dialog` and
`primitives`, plus `iab-first-paint` and `iab-dialog`, which export those rules
as strings. `dialog.css` and `iab-dialog.css` are available in the same
directory for deferred loading. The aggregate stylesheets remain available.

The setup CLI omits aggregate CSS imports for adapters that deliver their own
styles. Tailwind CSS 3 setups keep manual imports and disable automatic styles.

## @c15t/ui@3.0.0-alpha.7 (alpha)

### Show the consent banner at once, and fade it in only when it arrives late

The banner and the IAB banner no longer slide or scale in on a spring curve.
A banner that shows with the page is part of the first paint, where the
overshoot read as layout shift, so it now appears on its first frame. The
backdrop of a blocking banner appears with it.

A banner that arrives more than 100ms after the page first painted, such as
after a slow script or a client-side init, fades in instead of popping into a
page someone is already reading. It fades over `--c15t-duration-normal` on
`--c15t-easing-out` and never moves. Its root and backdrop carry
`data-entry="late"`, and `--consent-banner-entry-duration` and
`--consent-banner-entry-timing` (`--iab-consent-banner-entry-*` for the IAB
banner) set the fade. A banner rendered on the server always shows at once.
`@c15t/ui/utils/late-entry` exports the check as `isLateEntry`.

Hiding still fades the banner out where it did before, now without the slide
or scale, and on an ease-in curve so it speeds up as it leaves.
`disableAnimation` turns both fades off.

Add the `--c15t-easing-in` theme token, set with `motion.easingIn`. It defaults
to `cubic-bezier(0.55, 0.055, 0.675, 0.19)` and sets the banner's exit curve.

## @c15t/ui@3.0.0-alpha.6 (alpha)

### Build Next.js Pages Router apps without `transpilePackages`

A Next.js app with only a `pages/` directory builds with c15t's stock dialog.
Before, webpack builds failed with "Global CSS cannot be imported from within
node_modules" unless the app set `transpilePackages`, and Turbopack failed on
linked installs.

`styles.css` includes the preference dialog and widget rules again, and no
`@c15t/react` or `@c15t/ui` module imports CSS. The render-blocking stylesheet
grows by about 4.5 kB gzip.

`@c15t/ui/styles/dialog.css`, the `@c15t/ui/styles/dialog` module and
`c15t/astro/dialog.css` are now empty. They still resolve, so existing imports
keep building. Remove them.

### Open DevTools from the consent trigger toolbar

With `<ConsentDevTools>` mounted next to a visible `ConsentDialogTriggerToolbar`
or `ConsentDialogTrigger`, the trigger shows a DevTools button and DevTools
hides its floating launcher, so the two no longer overlap.
`ConsentDialogTrigger` becomes a two-button toolbar. The panel opens beside the
toolbar and follows it when dragged. DevTools restores its own launcher when no
trigger is visible.

For hosts that render their own launcher, DevTools instances gain
`dock(placement | null)` and `DevToolsState` reports the current `dock`.

### Switches follow the theme's primary color

The active switch track defaults to the primary color, in the light and dark
palettes and in a stylesheet that sets `--c15t-primary` directly. Before, a
theme that set `colors.primary` without `colors.switchTrackActive` kept the
switches blue. Set `colors.switchTrackActive` or `--c15t-switch-track-active`
for a different color. The default theme looks the same.

## @c15t/ui@3.0.0-alpha.5 (alpha)

### React provider on the shared runtime

`@c15t/react`'s `ConsentProvider` now renders the runtime from
`createConsentProviderRuntime`, the same one the Svelte provider uses, instead
of its own copy. Its props, hooks and the `runtime` prop are unchanged.
`ConsentRoot` in `@c15t/nextjs` and `@c15t/tanstack-start` picks this up.

**Breaking.** `persistence` and `storageConfig` are read once, when the
provider mounts. A new storage key used to move the stored choice to the new
key; now the choice stays where it was, data clearing keeps protecting that
key, and a warning is logged outside production. The same applies to every
provider runtime, including Svelte's. Migration: remount the provider to move
storage.

Behaviour that changes:

- A `prefetch` that is still marked `initialPolicyPending` is no longer
  adopted as the answer: the provider sends `/init`.
- Adopting a server-resolved `prefetch` raises `init:applied`, as an `/init`
  response does.
- A streamed `prefetch` that carries an experiment but arrives after mount
  keeps `experiment` in the `/init` request the provider falls back to.
- A provider rendered under a `consentSource` raises `init:applied` once the
  source is connected.
- After mount, a new `user`, `vendors`, `scripts` or blocker options apply
  once a small chunk has loaded, the first time options change. `enabled`,
  `overrides` and `consentCategories` still apply at once, and requests that
  new network rules match are held until the blocker has them.

`ConsentProvider` loads the code that applies a `prefetch` promise only when it
gets one, so an app that never streams consent state doesn't download it.
`ConsentRoot` in `@c15t/nextjs` and `@c15t/tanstack-start`, whose `state` is
usually streamed, ships that code in its first-load chunk, so a streamed state
applies as soon as it arrives instead of after one more request.

`@c15t/react`'s index now re-exports its values in groups with `export *`.
The names are the same. Under esbuild's code splitting, an app that imports
only `ConsentProvider` or a hook no longer loads the dialog trigger, branding
and draft modules on first load, because the deferred dialog no longer pulls
every module the index names into the first chunk.

`@c15t/ui`'s `setupColorScheme` moves to its own module,
`@c15t/ui/utils/color-scheme`. A provider that sets the color scheme no longer
shares a chunk with the dialog's focus-trap and scroll-lock helpers.
`@c15t/astro` imports it from the new path.

**Breaking.** `@c15t/ui/utils/dom` no longer exports `setupColorScheme`.
Migration: import it from `@c15t/ui/utils/color-scheme` or `@c15t/ui/utils`.
The old path is not kept as a re-export: Vite 8 (Rolldown) counts unused
imports when it checks a build's chunks for cycles, and in TanStack Start that
re-export closed one, so each module a lazy chunk shared with the route became
its own first-load file.

### Provider runtime

- `c15t/runtime/provider` (`@c15t/core/runtime/provider`) exports what a
  provider that loads modules on demand needs: `createConsentProviderRuntime`,
  `lazyRuntimeModule` and `lazyStreamPrefetch`, which loads the
  streamed-prefetch code only for a runtime whose `prefetch` is a promise.
  Importing `c15t/runtime` instead can keep the statically imported default
  modules in the first chunk under esbuild.
- `update()` returns a promise that settles once every change has applied.
  The comparison behind it loads with the first `update()`.
- A `consentSource` connects through a new `connectConsentSource` module
  (part of `defaultRuntimeModules`). The React provider imports it on demand;
  until it connects, no optional category is granted.
- IAB mounts through a new `mountIAB` module (`mountRuntimeIAB`, part of
  `defaultRuntimeModules`). A provider that passes its own modules without it
  ignores `iab`.
- With a script loader that loads on demand, data clearing now subscribes after
  the loader has loaded, so revocation callbacks run before browser data is
  removed.
- `persistence.now` is passed through to persistence; the runtime used to drop
  it.

## @c15t/ui@3.0.0-alpha.4 (alpha)

### Update documentation links

Point documentation links in CLI prompts and errors, runtime warnings, TSDoc, package READMEs and package homepages at the current c15t.com docs pages. The old addresses led to pages that were moved or removed.

### Apply `theme.slots` in React and Vue

`theme.slots` now styles the stock parts in React and Vue, as it already did in Svelte, Astro and the script tag. Each slot maps onto the matching `components` part (`consentDialogCard` onto `dialog.card`, `toggle` onto `switch.root`), and `components` wins where both set the same attribute. A slot with `noStyle: true` drops that part's stock classes and keeps the slot's and the part's own classes, as in the other adapters; a slot that sets only `noStyle` applies too. React used to accept `theme.slots` in its types and ignore it.

The `frame` and `consentDialogFooter` slot keys are removed: no adapter read them. Style the stock dialog's footer with `consentWidgetFooter`, and the `ConsentGate` placeholder with the new `consentGate` slots.

In Vue, the assigned experiment arm's `theme.slots` merge over the host theme's, as they already did in React, so an arm that changes only a slot renders its classes and styles.

A numeric length in a slot style, such as `{ padding: 8 }`, now renders as `8px` in Vue too. Vue writes style objects as given, so the number used to be dropped.

### Lay out banner actions by card width

The banner footer now switches layout on the card's width instead of the viewport's, so `--consent-banner-max-width` works on wide screens. A card narrower than 22rem puts Reject and Accept on one row and Customize on a full-width row below, where the buttons used to overflow the card. The default 440px card keeps its single row.

The `widget` chip is 20rem wide by default, so it now uses the same two-row footer on every screen size.

### Start the banner's entry from the stylesheet, and keep the collator off the init path

Canonical sets and fingerprint keys were sorted with
`String.prototype.localeCompare`, whose first call initialises the ICU
collator on the main thread before the banner can show. They now use a
comparator that applies the same root-collation order to printable ASCII
directly and only falls back to the collator for other strings, so every
fingerprint stays byte-identical.

Every framework also started the banner's entry transition its own way: the
script tag and Svelte inserted the hidden state, forced a layout and flipped
the class; React rendered hidden and flipped after a timer; Vue handed the
flip to `Transition`; Astro's prerendered banner did not animate at all.
`@c15t/ui` now carries the entry as `@starting-style` states, the
`bannerEntering`, `overlayEntering`, `dialogEntering` and `contentEntering`
classes, and each framework renders the banner in its visible state with the
entering class. The transition runs from the first frame with no hidden
render or layout read, and it runs the same way whether the banner arrives
from the server or the client. Astro's prerendered banner now fades in at
first paint like the others. Browsers without `@starting-style` show the
banner in place; the script tag keeps its class flip for them.

### Unwrap every c15t stylesheet for Tailwind 3

`@c15t/ui/postcss-tailwind3` now unwraps the `@layer` blocks of every built stylesheet a c15t package publishes, not only those of `@c15t/ui` and `@c15t/browser`. Two setups failed before:

- `@import '@c15t/svelte/styles.css'` in an app stylesheet. Tailwind 3 treated c15t's rules as part of its own components layer and purged them, leaving the Svelte and SvelteKit banner unstyled.
- `@c15t/astro/styles.css`, which Astro injects on every page. The Astro build failed with "`@layer components` is used but no matching `@tailwind components` directive is present".

The plugin also recognizes c15t stylesheets whose path carries a query, such as the `?transform-only` Astro adds to the dialog stylesheet.

A stylesheet under `packages/<name>/dist/` of a workspace only counts as c15t's when that package's `package.json` is named `c15t` or `@c15t/*`. Before, any `packages/sdk/ui/dist` or `packages/sdk/browser/dist` stylesheet matched, so another monorepo's own packages could lose their `@layer` blocks.

### Keep the Astro color scheme when a dialog opens

With `colorScheme: 'dark'` or `'system'`, opening the preference dialog with `ui: 'react'` removed `c15t-dark` from `<html>` unless the page also had a `dark` class, so the banner and dialog turned light. The dialog islands now leave the class to the page's colour-scheme setting. The provider option types in `@c15t/react` and `@c15t/ui` now accept `colorScheme: null`, which the providers already treated as "leave the class alone".

Set `colorScheme: 'none'` when your site's own theme switch sets `c15t-dark`. c15t then emits no colour-scheme script and never adds or removes the class, on boot, after ClientRouter navigations or when a dialog opens.

### Use the theme's motion tokens on the floating trigger

The floating dialog trigger now times its hover and snap transitions with `--c15t-duration-slow`, `--c15t-easing-out` and `--c15t-easing-in-out`. It read variables no theme sets, so `theme.motion` never reached it.

### Keep c15t styles above Tailwind v4 preflight

The layered stylesheets (`styles.css`, `styles/dialog.css`, `styles/primitives.css` and `iab/styles.css`) and `@c15t/astro/styles.css` now open with Tailwind v4's layer order, `@layer properties, theme, base, components, utilities;`. Cascade layers rank by the order they are first named, so a page that loaded c15t's stylesheet before Tailwind's put `components` below Tailwind's `base`, and preflight removed the banner's padding and borders. This happened on Astro sites using Tailwind v4, where the integration injects c15t's stylesheet first, and in apps that import c15t's stylesheet above their own. The order now holds whichever sheet loads first.

Without Tailwind the extra layers stay empty. If your CSS declares its own layer order, load that statement before c15t's stylesheet. The `.tw3.css` files are unchanged, and `@c15t/ui/postcss-tailwind3` removes the statement for Tailwind 3.

### Rename the remaining `frame` names to `consentGate`

**Breaking.** `ConsentGate` was called `Frame`, and several names still said so. They now say `consentGate`:

- The translations section `frame` is now `consentGate` (`consentGate.title`, `consentGate.actionButton`, `consentGate.policyBlocked`, `consentGate.loading` and `consentGate.error`) in every bundled language, in `CompleteTranslations` and `Translations`, in the `/init` response schema, in `@c15t/backend` responses and in the React Native translation types. `FrameTranslations` is now `ConsentGateTranslations`, and the old name stays as a deprecated alias.
- The stylesheet `@c15t/ui/styles/components/frame` is now `@c15t/ui/styles/components/consent-gate`, and its custom properties are `--consent-gate-*` instead of `--frame-*`.
- The placeholder's test ids are `consent-gate-placeholder` and `consent-gate-button` instead of `frame-placeholder` and `frame-open-dialog`. Its title now has `consent-gate-title`.

Copy under the old key still works. When custom translations, `i18n.messages`, stored copy or an older backend's `/init` response has `frame`, c15t reads it as `consentGate`, with `consentGate` winning key by key when both are set, and logs a warning once outside production. `@c15t/translations` exports the conversion as `migrateLegacyTranslationKeys`. The `frame` stylesheet subpaths stay as deprecated aliases of `consent-gate` for this alpha.

`theme.slots` has a `consentGate` family for the placeholder: `consentGate` for the card, `consentGateTitle` and `consentGateButton`. React, Next.js, TanStack Start, Vue and Svelte apply them. React and Vue also take the same parts as `components['consent-gate'].root`, `.title` and `.button`, and `components` wins where both set an attribute. `consentGateButton` applies on top of `buttonPrimary`.

### Accept `disableAnimation` on the Svelte dialogs

`ConsentDialog` and `IABConsentDialog` take a `disableAnimation` prop that overrides the provider's `disableAnimation` for that dialog, as `ConsentBanner` and the React dialogs already do.

The IAB dialog's backdrop now fades in when the dialog opens, like the consent dialog's and the banners'. It used to appear at full opacity at once. `disableAnimation` on the dialog or the provider turns the fade off, and so does a reduced-motion preference.

### Apply `generateThemeCSS` output wherever it lands in the page

A theme rendered with `generateThemeCSS` used the same selectors as the
default tokens in `styles.css`, so whichever came later in the document won.
SvelteKit writes `<svelte:head>` content before its stylesheet links, so a
theme rendered there, as the SvelteKit guide shows, was replaced by the
defaults. The generated selectors now carry one more specificity point
(`:root:root`, `.c15t-theme-root.c15t-theme-root`), so in the document the
theme overrides the defaults before or after the stylesheet. Inside a shadow
root, `:host` keeps the defaults' specificity, so the theme still has to come
after the stylesheet there; the script tag's mount already writes it last.
This covers `ConsentTheme` in
React, Next.js and TanStack Start, Astro's server-rendered theme and the
script tag's `theme` option too.

Your own CSS that sets `--c15t-*` variables on plain `:root` next to a
generated theme now loses to the theme. Put those values in the theme, or
raise the selector to `:root:root`.

### Add CSS variables for the "Secured by" tag

Restyle the branding tag on the banner and dialog with `--consent-branding-tag-background-color`, `--consent-branding-tag-border-color`, `--consent-branding-tag-text-color`, `--consent-branding-tag-mark-color` and `--consent-branding-tag-shadow`. `--consent-branding-tag-attached-edge-width` draws a border on the edge where the tag meets the card, which has none by default.

Without these variables set, the tag looks the same as before.

### Open the preference dialog with focus on its first control

The consent dialog and the IAB dialog used to focus their own container on
open and draw a focus ring around the whole card for keyboard users. They now
focus the first tabbable control inside the panel, the way dialog libraries
such as Base UI do, so the ring lands on a control. Screen readers still
announce the title and description as focus enters, through the panel's
`aria-labelledby` and `aria-describedby`. Blocking banners keep focusing
their container so no action button is favored. `setupFocusTrap` in
`@c15t/ui` takes an `initialFocus` option, and the React hook, Svelte action
and Vue composable pass it through.

### Fix IAB feature styling, accessibility, and Astro script escaping

Apply theme spacing and typography to the IAB feature section. Hide decorative
feature disclosure arrows from screen readers in Vue. Escape Astro client module
paths and adapter names when generating page scripts.

### Remove unused banner card animation rules

The banner and IAB banner stylesheets no longer carry `.card[data-state]` animation rules or the `--consent-banner-entry-animation`, `--consent-banner-exit-animation`, `--iab-consent-banner-entry-animation` and `--iab-consent-banner-exit-animation` variables that fed them. No banner ever set `data-state` on its card, so the rules never applied. The banners animate through their visible, hidden and entering classes as before. The `iab-consent-banner.css` animations export keeps its keyframes.

`setupColorScheme()` no longer throws where `matchMedia` is missing, as in some embedded webviews. `'system'` is light there. The motion token TSDoc now gives the real duration defaults: 80ms, 150ms and 200ms.

### Let the theme reach legal links, the ConsentGate placeholder and IAB highlights

Several parts of the UI used fixed values instead of theme tokens, so a custom `theme` left them on c15t's defaults. They now follow the theme:

- Legal links use `colors.primary`. In dark mode they use the dark primary, which is lighter than the previous fixed blue.
- The ConsentGate placeholder takes its font, colors, radius and shadow from the theme.
- The IAB dialog's selected-vendor banner and search focus ring are tints of `colors.primary` instead of a fixed blue.
- A disabled switch's outline uses `colors.border`, so it no longer shows a light ring in dark mode.
- The preference accordion and vendor list focus rings use `colors.primary`, with the same dark-mode fix as legal links. Their arrows and category descriptions are shades of `colors.textMuted`, matching the old greys with the default theme.
- The dialog and banner entrance springs, accordion and collapsible fades, tab transitions and the placeholder fade-in use the `motion` easings and durations.
- The IAB dialog title and banner title use `typography.fontSize.lg`, and the dialog footer and legal links use `fontSize.sm`.

With the default theme, the light-mode changes are small shifts in shade and easing.

### Keep Vue components styled next to Tailwind 4

Vue components import their stylesheets one component at a time, and Vite links those stylesheets ahead of the app's CSS when they share a chunk. The first of them declared `@layer components` before Tailwind 4 declared `base`, so Tailwind's preflight removed the banner's padding, borders and button backgrounds. Each `@c15t/ui/styles/components/*.css` file now opens with Tailwind 4's layer order, `@layer properties, theme, base, components, utilities;`, as the aggregate stylesheets already did.

The dialog trigger stylesheet now keeps its rules in `@layer components` as well, so a Tailwind utility passed to the Vue trigger overrides it the same way it does in React.

### Support IAB TCF 2.4

c15t now follows TCF 2.4 and TCF Policies v5.0.b. Existing TC strings stay valid.

- The IAB preference centre shows Features in their own section with the IAB standard text and no controls. Special Purposes stay locked.
- `__tcfapi` TC data includes `vendor.disclosedVendors`.
- `isServiceSpecific` is deprecated. TC strings always set IsServiceSpecific=1.
- Vendors that declare only Special Purposes no longer get a legitimate interest bit.
- GVL schemas keep unknown fields, so `standardTexts` survives the backend cache.

### Migration

Headless IAB UIs: `resolveIABDialogDisplayModel` now returns Features in `featureRows` instead of `essentialRows`. Render them without a control, under `featuresStandardText` or your `features.description` translation when it is `null`.

### Use the theme font in the preference list

The preference list in the consent dialog and consent widget now uses `typography.fontFamily` from your theme, like the dialog's title and buttons. It used a fixed system font stack before, so a themed dialog showed its category rows in a different font.

### Keep fixed elements still when a consent dialog locks scrolling

A blocking banner or dialog no longer shifts the page sideways on systems that show classic scrollbars, such as Windows, Linux and macOS with "Always show scrollbars" enabled. The scroll lock used to pad `<body>` by the scrollbar width, which kept in-flow content in place but still widened the viewport, so fixed headers, right-aligned controls and side panels jumped by the scrollbar width. It now sets `scrollbar-gutter: stable` on `<html>` while the page is locked, so the viewport keeps its width. Pages without a visible scrollbar get no gutter, and a `stable` gutter the page already sets is left alone. Browsers without `scrollbar-gutter` support still get the `<body>` padding.

The lock now also works on pages that set `overflow` on `<html>`, where hiding `<body>` overflow alone did not stop the page scrolling, and it restores inline `overflow-x` or `overflow-y` values it replaced instead of clearing them.

### Use `styles.css` with Tailwind 3

Tailwind 3 apps now import the same stylesheet as every other setup, such as `c15t/react/styles.css` or `c15t/next/styles.css`, and run `@c15t/ui/postcss-tailwind3` before `tailwindcss`. The plugin previously skipped the entry stylesheets, so Tailwind 3 apps had to pick `styles.tw3.css`, and the dialog stylesheet still needed the plugin. It now also flattens `styles.css` and `iab/styles.css`, handles c15t rules that Vite or `postcss-import` inline into your own stylesheet, and covers `@c15t/browser/styles.css` for light-DOM setups, where Tailwind 3 previously dropped the rules without an error and its preflight stripped the banner's button padding and borders.

```js title="postcss.config.mjs"
export default {
	plugins: {
		'@c15t/ui/postcss-tailwind3': {},
		tailwindcss: {},
		autoprefixer: {},
	},
};
```

Use the object form: Vite's PostCSS config loader rejects plugin names in an array.

Import the stylesheet above your `@tailwind` directives. `postcss-import` ignores an `@import` that follows other rules, so the previously documented position between `@tailwind components` and `@tailwind utilities` dropped the c15t rules in Vite apps. When the plugin is missing, Tailwind 3's build error now shows a comment naming it.

`c15t setup` now imports `styles.css` for Tailwind 3 and adds the plugin to your PostCSS config, replacing an existing `styles.tw3.css` import. Before this, it imported `styles.tw3.css` without the plugin, and the build failed on the dialog stylesheet. Setup also installs `@c15t/ui`, so pnpm can resolve the plugin. It edits the active plugin list, including `[name, options]` tuples, and ignores commented-out examples. If the config passes an imported `tailwindcss` binding, lists the c15t plugin after `tailwindcss`, or has no single plugin list to edit, if `package.json` holds the PostCSS config, or if several config files exist, setup prints the change to make instead of guessing which one your build reads. The v1 to v2 `add-stylesheet-imports` codemod keeps importing `styles.tw3.css`, because the plugin does not exist in v2.

`styles.tw3.css` and `iab/styles.tw3.css` still ship and work with the plugin.

### Keep checked switches inside their track in right-to-left languages

In Arabic, Hebrew and other right-to-left copy, a checked switch in the preference dialog now moves its thumb to the left end of the track. The rule only matched a `dir` attribute on the switch itself, which no adapter sets, so the thumb slid past the track's edge.

### Stop banner and dialog motion under reduced motion in every adapter

The `prefers-reduced-motion: reduce` rules now use the same selectors as the rules that animate each part, so they win wherever an adapter puts the class. They were one class lighter for the banner and dialog, so Vue, Nuxt and Astro banners still slid in for visitors who asked for less motion. The fix also covers the sidebar dialog, secondary and dark button hovers, tab triggers, the accordion row and the IAB tab indicator.

### Add trigger slots and keep slot classes under `noStyle`

`theme.slots` gains `consentDialogTrigger` and `consentDialogTriggerIcon` for the floating button that reopens the preference center and its icon, the parts React and Vue style with `components.trigger.root` and `components.trigger.icon`. The Svelte `ConsentDialogTrigger` applies both, including a slot's `style`.

`resolveStyles` now keeps theme slot classes and styles under `noStyle` and drops only the stock classes. Before, a component that passed its own `noStyle` flag lost the theme slot's classes, and one that passed a `baseClassName` kept the stock class. In `@c15t/svelte`, the banner, dialog and widget parts now keep their `theme.slots` classes when `noStyle` is set, and the widget's footer button group reads `consentWidgetFooterSubGroup` instead of `consentWidgetFooter`.

### Stop the floating trigger's transitions when `disableAnimation` is set

The floating dialog trigger and the trigger toolbar now carry `data-disable-animation` when the provider's `disableAnimation` is on, and the stylesheet then drops their hover and snap-to-corner transitions. They already stop under `prefers-reduced-motion: reduce`.

## @c15t/ui@3.0.0-alpha.3 (alpha)

### Render theme CSS on the server

**Breaking.** The browser no longer generates theme CSS. `ConsentProvider` (and `ConsentRoot`) used to turn `options.theme` tokens into a `<style id="c15t-theme">` element on every page, so every visitor downloaded the theme generator and the default theme, about 1.7 KB gzip. The package stylesheet already carries the default tokens, so the provider now renders no theme style at all.

Render custom tokens with the new `ConsentTheme` component, exported from `@c15t/react`, `@c15t/nextjs`, `@c15t/tanstack-start` and the `c15t/react`, `c15t/next` and `c15t/tanstack-start` entries. It is not a client component: render it from a Server Component and the generator stays on the server. `ConsentTheme` takes `theme`, `colorScheme` (`'light'`, `'dark'` or `'system'`, applied before hydration) and `nonce`. `generateThemeCSS()` from `@c15t/ui/theme` now escapes `<`, so its output is safe inside a `<style>` element wherever you render it.

`@c15t/svelte`'s provider no longer injects the token CSS after hydration, which also removes the one-frame flash of default colors in SvelteKit. `@c15t/astro` now renders the integration's `theme` tokens on the server, next to the config script, instead of leaving them to the dialog islands.

### Migration

- **Next.js App Router.** Move the theme to a module without `'use client'`. Render `<ConsentTheme theme={theme} />` in the root layout (a Server Component) next to your consent wrapper, and pass `colorScheme` and `nonce` there if you set them on `ConsentRoot`. Keep `options.theme` on `ConsentRoot` only for `consentActions` and slot styles.
- **Next.js Pages Router.** Render `ConsentTheme` in `pages/_document.tsx`.
- **TanStack Start.** Return `generateThemeCSS(theme)` from a `createServerFn` handler in the root loader and render it in a `<style id="c15t-theme">` in the head. Rendering `ConsentTheme` in the root component also works but ships the generator.
- **React without server rendering.** Render `ConsentTheme` next to the provider (this ships the generator), or put the output of `generateThemeCSS(theme)` in your stylesheet.
- **SvelteKit.** Return `generateThemeCSS(theme)` from `+layout.server.ts` and render it inside `<svelte:head>`. Keep slot styles and `consentActions` in `options.theme`.
- **Astro.** Keep tokens in the integration's `theme`. Tokens in the client entrypoint's `theme` are no longer applied.
- **Light and dark at runtime.** Render `ConsentTheme` without `colorScheme` and toggle the `dark` class on `<html>` (for example with next-themes): its output holds both schemes. The provider's `colorScheme` option still keeps the `c15t-dark` class in sync after hydration.
- **Switching token sets at runtime.** Render `ConsentTheme` from a client component and change its props.
- Keep importing the package stylesheet. It holds the default tokens the provider used to inject.

In development, the provider warns when `theme` holds tokens but the page has no `c15t-theme` stylesheet.

### Keep dialog CSS out of the render-blocking stylesheet

**Breaking.** `styles.css` now carries only what a first paint can show: the default tokens, every c15t CSS variable, and the rules for the banner, `ConsentDialogTrigger` and the `ConsentGate` placeholder. It shrinks from 125 KB to 66 KB (16.2 KB to 8.8 KB gzipped). The dialog and preference-widget rules moved to `@c15t/ui/styles/dialog.css`, which the dialog's module imports, so your bundler ships them with the dialog's lazy chunk and applies them before the dialog renders. In a Next.js production build the page's stylesheet drops from 18.2 KB to 10.6 KB gzipped.

- `@c15t/ui/styles.css` and `styles.tw3.css` no longer contain the dialog, preference widget, accordion, switch, tabs, collapsible, preference item or vendor list rules. React, Next.js and TanStack Start load them for you. If you render `@c15t/ui` class maps for those parts in your own components, import `@c15t/ui/styles/dialog.css`.
- `@c15t/react/primitives` and every `@c15t/react/primitives/*` entry load the dialog stylesheet, because the accordion, collapsible, preference item, switch and tabs rules moved there.
- JavaScript loads the dialog rules through the new `@c15t/ui/styles/dialog` module. Bundlers follow its import of `styles/dialog.css`; under the `node` export condition it imports nothing, so plain Node (the Pages Router, or SSR that keeps dependencies external) can load every `@c15t/react` entry. Import it instead of the `.css` file from components that can run on the server.
- The rules for the `@c15t/ui/styles/primitives` class maps moved to `@c15t/ui/styles/primitives.css`. The React components never used them. `c15t/svelte/styles.css` imports them; other hosts that render those class maps import the file themselves.
- `iab/styles.css` no longer repeats the default tokens and the shared rules. Import it after `styles.css`, as the IAB guides already say.
- Tailwind 3: the dialog stylesheet goes through your PostCSS pipeline, and Tailwind 3 rejects its `@layer components` block. Add `@c15t/ui/postcss-tailwind3` before `tailwindcss` in your PostCSS plugins. Without it the build fails with "`@layer components` is used but no matching `@tailwind components` directive is present".
- If you import `styles.css` into a named layer (`@import '…/styles.css' layer(c15t)`), the dialog rules still join the top-level `components` layer.

Svelte, Astro, Vue and the script-tag build render the same styles as before. `c15t/svelte/styles.css` still holds every rule, because Svelte loads its dialog with the page. Astro injects the banner rules; the React and Svelte dialog islands import the rest, which Astro links on every page, and with `ui: 'vue'` the integration injects them. If you set `styles: false` with `ui: 'vue'`, also import `@c15t/ui/styles/dialog.css`. `@c15t/browser` inlines the dialog rules as before.

### Load each component stylesheet rule once

Apps that import `styles.css` no longer download component rules a second time. The `@c15t/ui/styles/components/<name>` class maps used to import their own CSS, so bundlers such as Next.js with Turbopack emitted extra stylesheets for the banner, actions, legal links and consent gate on first load, and for the dialog when it opened, all duplicating rules already in `styles.css`. Class maps now carry no CSS, and `styles.css` stays the single source for React, Next.js, TanStack Start, Svelte and Astro.

Vue components still include their styles: they now import the matching `@c15t/ui/styles/components/<name>.css` files directly, and Vue apps emit the same CSS as before.

If you imported `@c15t/ui/styles/components/<name>` class maps in your own components and relied on them to load CSS, import `styles.css` once, or import the matching `<name>.css` file.

## @c15t/ui@3.0.0-alpha.2 (alpha)

### Fix declaration imports for Node16 and NodeNext

Fix declaration imports for TypeScript consumers using Node16 or NodeNext resolution. Preserve explicit JavaScript filenames so exported APIs retain their types without requiring `skipLibCheck`.

### Granular consent

Grant a category and still turn one vendor off, outside IAB TCF. Declare vendors with the `vendors` option or the backend manifest, then name them with `vendor` on scripts and network rules and `data-vendor` on iframes. A target loads when its category passes and its vendor is not off; `alwaysLoad` scripts see the result in their callbacks.

The preference centers in React, Next.js, TanStack Start, Vue, Nuxt and Svelte list each category's vendors with a switch per vendor. Switches edit the draft and record on Save, disable while the category is off, and clear on Accept all and Reject all. React adds `useVendorDraft`, `useVendorAllowed`, `useDeclaredVendors` and `useVendorChoice`; `useConsentDraft` gains `vendors` and `setVendor`; the Svelte manager state gains `selectedVendors` and `setSelectedVendor`.

Denials persist in a `<storageKey>-vendors` cookie and localStorage entry and reach the backend as `vendorChoice`. Migration `4-vendor-choice` adds the column, so run the migrator before deploying. A denial has no expiry and does not delete cookies the vendor already set.

Also fixed: the Vue preference center rendered its switches and category rows unstyled in Nuxt, and the Vue and Svelte category description colour differed from React's.

# @c15t/ui

## 3.0.0-alpha.1

### Patch Changes

- 46f45c4: Render theme CSS in the server HTML to prevent React and Next.js consent banners from flashing default styles before hydration. Preserve the stylesheet and CSP nonce through hydration, and escape theme values so HTML-like strings remain inside the stylesheet.

  Apply explicit dark mode and system color preferences before hydration while preserving client-side theme updates.

  Reduce the theme generator's initial JavaScript and generated CSS size without changing theme tokens or contrast colors.

- Updated dependencies [dd44a61]
  - @c15t/core@3.0.0-alpha.1

## 3.0.0-alpha.0

### Major Changes

- 4460e3e: This v3 alpha is for internal use only. APIs are unstable, and breaking changes will occur between alpha releases.

  Introduce the c15t umbrella package, shared consent runtime and policy rules, rewritten backend, and new framework and script-tag integrations. Update the CLI, IAB support, DevTools, and shared styles for v3.

  Packages now ship ESM only. Keep related packages on compatible v3 alpha versions.

  Export `defineTheme` and the `Theme` type from the React, Next.js, TanStack Start, and Vue entries so themes can use the same imports as their framework integration.

  Restrict iframe-blocker URL activation to HTTP and HTTPS. Replace backtracking URL and theme parsing expressions, correct the PostHog hostname boundary, and fix CLI layout detection for nested route groups and locale directories.

  Serve a stale consent manifest from the server adapters' in-process cache inside the backend's `stale-while-revalidate` window while one background request revalidates it, instead of blocking every request after `s-maxage` expires; a failed or timed-out revalidation keeps the stale manifest. The backend sends its manifest cache policy as `CDN-Cache-Control` too, so Vercel's CDN forwards it. Add `onBackgroundRevalidate` to the core cache and every server adapter for runtimes that stop detached work after the response.

### Patch Changes

- Updated dependencies [4460e3e]
  - @c15t/core@3.0.0-alpha.0
  - @c15t/translations@3.0.0-alpha.0

## 2.2.2

### Patch Changes

- 184b491: Read the [c15t 2.3.0 changelog](https://c15t.com/changelog/2.3.0) for the complete release notes and upgrade context.
- Updated dependencies [184b491]
  - c15t@2.3.0
  - @c15t/translations@2.3.0

## 2.2.2-canary-20260930161603

### Patch Changes

- 9c613d4: Fix declaration imports for TypeScript consumers using Node16 or NodeNext resolution. Preserve explicit JavaScript filenames so exported APIs retain their types without requiring `skipLibCheck`.
- 808ece2: Support IAB TCF 2.4 and TCF Policies v5.0.b.

  - `IABConsentDialog` shows Features in their own section with the IAB standard text and no controls. Special Purposes stay locked.
  - `__tcfapi` TC data includes `vendor.disclosedVendors`.
  - `isServiceSpecific` is deprecated. TC strings always set IsServiceSpecific=1.
  - Vendors that declare only Special Purposes no longer get a legitimate interest bit.
  - Decoding a TC string keeps vendor IDs above 1000.

  No migration needed. Existing TC strings stay valid.

- Updated dependencies [9c613d4]
- Updated dependencies [6e3e3ff]
- Updated dependencies [9c613d4]
- Updated dependencies [808ece2]
- Updated dependencies [df62294]
  - c15t@2.3.0-canary-20260930161603
  - @c15t/translations@2.3.0-canary-20260930161603

## 2.2.1

### Patch Changes

- Updated dependencies
  - c15t@2.2.1
  - @c15t/translations@2.2.1

## 2.2.0

### Patch Changes

- Read the [c15t 2.2.0 changelog](https://c15t.com/changelog/2.2.0) for the complete release notes and upgrade context.
- Updated dependencies
  - c15t@2.2.0
  - @c15t/translations@2.2.0

## 2.2.0-canary-20260731105620

### Patch Changes

- c187c9d: Add a `nonce` option for nonce-based Content Security Policies

  The injected `<style id="c15t-theme">` element previously carried no nonce, so a strict CSP blocked it unless you allowed `'unsafe-inline'`. Setting `nonce` on the provider options now applies it to that stylesheet and to every `<script>` element created by the script loader. A per-script `nonce` still takes precedence.

  ```tsx
  <ConsentManagerProvider options={{ mode: "offline", nonce }}>
    {children}
  </ConsentManagerProvider>
  ```

- Updated dependencies [c187c9d]
  - c15t@2.2.0-canary-20260731105620

## 2.2.0-canary-20260727202135

### Minor Changes

- ace6760: Add a policy-aware `consentActions.primary` theme key. It styles whichever action(s) the active policy marks as primary (`ui.banner.primaryActions`), so the policy decides which action is primary while the theme decides how a primary action looks. Resolution order: explicit props → per-action keys (`accept`/`reject`/`customize`) → `primary` → `default` → fallback.

  The IAB consent banner previously hardcoded its button variants, bypassing `consentActions`; it now resolves button treatments through the same logic, keeping its stock styling as the fallback.

### Patch Changes

- b032a69: Add `ConsentDialogTriggerToolbar` to React and Next.js as an opt-in, draggable toolbar with app-owned actions and exactly one built-in consent preferences action. The existing `ConsentDialogTrigger` remains unchanged.
- 16a1f82: Dependency audit for the next release: remove unused `@orpc/*` dependencies from `@c15t/backend` and `@c15t/node-sdk`, update runtime dependencies (hono 4.12.27, valibot 1.4.2, defu 6.1.7, jose 6.2.3, zod 4.4.3, zustand 5.0.14, xstate 5.32.4, and more), and force security floors for kysely (SQL injection fixes) and protobufjs via workspace overrides. Builds now use TypeScript 7 (native compiler) with rslib 0.23 for type checking and declaration emit; emitted types are semantically unchanged.
- Updated dependencies [1d24803]
- Updated dependencies [05b0abb]
- Updated dependencies [16a1f82]
- Updated dependencies [c8690f9]
- Updated dependencies [ace6760]
- Updated dependencies [c7e53ff]
- Updated dependencies [ace6760]
- Updated dependencies [e4315bd]
- Updated dependencies [5406a8d]
- Updated dependencies [0c97773]
- Updated dependencies [ca7784f]
- Updated dependencies [30cb116]
- Updated dependencies [c8690f9]
  - @c15t/translations@2.2.0-canary-20260727202135
  - c15t@2.2.0-canary-20260727202135

## 2.1.0

### Minor Changes

- 4a89092: Expanded the script loader with a registry-backed provider system and a much
  broader set of consent-aware integrations. New helpers cover analytics,
  advertising pixels, functional tools, and tag managers, including Ahrefs,
  Cloudflare Web Analytics, Fathom, Hotjar, Matomo, Microsoft Clarity, Mixpanel,
  Plausible, PromptWatch, Rybbit, Segment, Umami, Vercel Analytics, Reddit Pixel,
  Snapchat Pixel, and Crisp/Intercom.

  Provider manifests now share common utilities for script URL resolution, boolean
  data attributes, install-step builders, Google consent mapping, and lifecycle
  execution. The package also includes registry metadata, focused provider tests,
  and engine coverage so script helpers resolve predictable loader URLs,
  attributes, consent callbacks, and queued vendor calls.

  Google Tag and Google Tag Manager boot timestamps now resolve during script
  lifecycle execution instead of helper construction, which keeps documented setup
  patterns compatible with Next.js Cache Components prerendering.

  PostHog now supports explicit EU/US region selection, keeps the bootstrap script
  host aligned with an explicit API host, and exposes loading modes for immediate
  cookieless consent sync, consent-gated loading, or disabling the helper without
  issuing a PostHog network request.

  Updated the docs and CLI generation prompts so these providers are discoverable
  from the integration docs and script-loader setup flows.

### Patch Changes

- Updated dependencies [1588a24]
- Updated dependencies [4a89092]
  - @c15t/translations@2.1.0
  - c15t@2.1.0

## 2.0.3

### Patch Changes

- Updated dependencies [748536a]
  - c15t@2.0.4

## 2.0.2

### Patch Changes

- 10cec50: Fix consent widget footer slot styling so container classes no longer leak onto nested footer subgroups.

## 2.0.1

### Patch Changes

- 50e17f0: Fix Tailwind CSS v3 stylesheet packaging so package resolvers that do not follow nested CSS imports still include the generated c15t component rules.

  Root `styles.tw3.css` and `iab/styles.tw3.css` proxy entrypoints are now published, and the React/Next.js Tailwind v3 dist stylesheets inline the generated UI CSS instead of forwarding through nested package imports.

## 2.0.0

### Major Changes

- 32617c9: Changelog available at https://c15t.com/changelog/2.0.0

### Patch Changes

- Updated dependencies [32617c9]
- Updated dependencies [32617c9]
  - c15t@2.0.0
  - @c15t/translations@2.0.0

## 2.0.0-rc.11

### Patch Changes

- aa2bb42: Fix consent switch sizing so it renders consistently in Tailwind and non-Tailwind apps.

  - `@c15t/ui`: make the shared switch primitive use an explicit `border-box` layout, size its track independently of host box-model resets, and clip the track so the thumb ring does not bleed past the edge.
  - `@c15t/react`: publish the updated prebuilt consent UI styling so React consumers pick up the normalized switch sizing.
  - `@c15t/nextjs`: publish the updated stylesheet bridge so Next.js installs pick up the normalized switch sizing as well.

## 2.0.0-rc.10

### Minor Changes

- 79ae8cf: Remove the legacy stock-branding theme keys and require the new explicit tag slots for prebuilt consent surfaces.

  - `@c15t/react`: stop resolving stock banner/dialog/widget/IAB branding tags through legacy footer-branding aliases and render the standalone widget/dialog tags without the old footer-wrapper compatibility path.
  - `@c15t/ui`: add explicit branding tag slots for each prebuilt surface: `consentBannerTag`, `consentDialogTag`, `consentWidgetTag`, `iabConsentBannerTag`, and `iabConsentDialogTag`.

  Breaking change:

  - `consentWidgetBranding` has been removed. Use `consentWidgetTag`.
  - `consentDialogFooter` no longer styles the stock dialog branding tag. Use `consentDialogTag`.
  - Style stock banner and IAB branding tags via the new explicit tag slots instead of footer-related keys.

### Patch Changes

- 64d6009: Replace the shared `clsx` dependency with a local `cn` implementation owned by `@c15t/ui`.

  - `@c15t/ui`: own the public `ClassValue` type and `cn(...)` implementation directly instead of re-exporting them from `clsx`, with coverage for nested arrays, object maps, numeric values, and ordering.
  - `@c15t/react`: continue consuming the shared `@c15t/ui` class helper while dropping the now-unused direct `clsx` dependency from the published package.
  - `@c15t/dev-tools`: remove the unused direct `clsx` dependency from the published package manifest.

- 7576dc1: Derive `textOnPrimary` automatically from the active `primary` theme color when it is omitted, so primary-filled surfaces such as stock branding tags keep a readable foreground by default.

  - add a shared contrast helper in the UI theme utilities and use it as the fallback for `textOnPrimary`
  - preserve explicit `textOnPrimary` overrides for consumers who need a fixed branded foreground

- Updated dependencies [9579b62]
  - c15t@2.0.0-rc.10

## 2.0.0-rc.9

### Patch Changes

- 59b850b: Harden the prebuilt consent-surface branding against host-page CSS so the INTH and c15t wordmarks stay correctly sized across docs, marketing sites, and other embedded app shells.

  - `@c15t/react`: wrap both prebuilt full-logo branding paths in shared internal wordmark containers instead of attaching sizing classes directly to the raw `svg` elements.
  - `@c15t/ui`: move the logo constraints onto the internal branding wrappers and nested `svg` elements, adding explicit flex, max-width, block-layout, and aspect-ratio rules so global host-page `svg` styles cannot blow up or collapse either wordmark.
  - `@c15t/nextjs`: keep the published styled surface behavior aligned with the hardened React/UI branding path used by the prebuilt consent banner and dialog components.

## 2.0.0-rc.8

### Patch Changes

- cd9c830: Fix the `PolicyActions` DX regressions and the published stylesheet packaging for the prebuilt consent UI.

  - `@c15t/ui`: deduplicate policy-action helper ownership behind `c15t`, normalize widget footer subgroup naming, and add direct coverage for action-group flattening.
  - `@c15t/react`: share the internal `PolicyActions` renderer across banner and widget, add `consentAction` to policy-action render props so stock overrides preserve built-in theming, restore the banner default footer layout when policy hints do not provide a layout, and extend regression coverage.
  - `@c15t/nextjs`: keep the published stylesheet bridge files aligned with the package entrypoints and publish-artifact guard.

- fee82fd: Refine prebuilt consent-surface branding so it feels attached to the UI instead of appended.

  - `@c15t/react`: add attached branding tags to the stock consent banner, consent dialog, IAB banner, and IAB dialog; localize the branding copy through translations; and add a `hideBranding` prop to the stock `ConsentBanner` component.
  - `@c15t/nextjs`: keep the published stylesheet entrypoints aligned with the updated prebuilt branding treatment while simplifying stylesheet distribution to reference upstream package styles directly.
  - `@c15t/ui`: update the shared consent branding tag styles for tighter edge attachment, smaller visual footprint, and consistent banner/dialog treatment across standard and IAB surfaces.
  - `@c15t/translations`: add the shared localized branding copy used by the updated prebuilt consent surfaces.

- Updated dependencies [43f1b68]
- Updated dependencies [3d4c107]
- Updated dependencies [c944e35]
- Updated dependencies [5956531]
- Updated dependencies [fee82fd]
  - c15t@2.0.0-rc.8
  - @c15t/translations@2.0.0-rc.8

## 2.0.0-rc.7

### Minor Changes

- ec30bd1: feat(primitives): shared UI primitive runtime, framework adapters, and runtime performance

  - Extract seven framework-agnostic primitives into `@c15t/ui/primitives`: accordion, button, collapsible, dialog, switch, tabs, and preference-item
  - Add `PreferenceItem` compound component that unifies three separate expandable-row patterns (Radix Accordion, custom button + AnimatedCollapse, manual state) into a single composable primitive with semantic slots
  - Publish framework adapter packages (`@c15t/solid`, `@c15t/vue`, `@c15t/svelte`) re-exporting shared primitives and CSS variant generators
  - Add cross-framework storybooks with shared play-function interaction tests and CI test-runner integration

  **Mobile viewport fixes:**

  - Add `box-sizing: border-box` to all fixed-position consent roots (banner, dialog, IAB variants) — prevents horizontal overflow on narrow viewports
  - Constrain dialog card with `max-height: 100%` and scrollable content area — prevents title/description from being pushed off-screen on small devices

  **Runtime performance (react-browser-bench, full-ui scenario):**

  - Memoize `useTheme()` deep merge with `useMemo` — reduces calls from 35 to 23 (-35%), total time from 0.10 ms to 0.02 ms (-80%)
  - Replace `offsetWidth`/`offsetHeight` visibility checks in focus trap with `checkVisibility()` API — eliminates forced synchronous layout on every Tab keypress
  - Both optimizations are in `@c15t/ui` and benefit all frameworks equally

## 2.0.0-rc.6

### Patch Changes

- 5c8ee05: feat(styles): ship explicit stylesheet entrypoints for prebuilt UI

  - Publish explicit `styles.css` and `iab/styles.css` entrypoints for prebuilt UI in `@c15t/ui`, `@c15t/react`, and `@c15t/nextjs`
  - Update docs and CLI setup so stylesheet imports and Tailwind host-app configuration are explicit
  - Support the documented Tailwind 3 and Tailwind 4 layering model without requiring `!important`
  - Add automated first-paint CDP benchmark (`benchmarks/vite-react-repro/scripts/run-first-paint-bench.ts`)

  **Bundle impact (vite-react-repro):**

  - JS: 435.5 KB → 361.0 KB (-74.5 KB raw, -13.4 KB gzip / -11%)
  - CSS: 0.8 KB → 49.2 KB (moved from JS to CSS — net gzip saving: -6.5 KB / -5%)
  - `createElement("style")` runtime calls: eliminated
  - JS heap: -143 KB (-8%)

  **Main-thread impact (6x CPU throttle, 3 runs × 60 samples):**

  - JS evaluation: 64.5 ms → 53.1 ms (-11.4 ms / -17.7%)
  - Total → first paint: 87.8 ms → 76.5 ms (-11.3 ms / -12.9%)

- Updated dependencies [e08e52c]
- Updated dependencies [bb3ab0f]
- Updated dependencies [1a724fc]
  - c15t@2.0.0-rc.6

## 2.0.0-rc.5

### Patch Changes

- 5f30a3b: Add browser prefetch utilities for faster consent banner visibility

  - New `buildPrefetchScript()` and `getPrefetchedInitialData()` in `c15t` core to start the `/init` request before framework hydration
  - New `C15tPrefetch` component in `@c15t/nextjs` using `next/script` with `beforeInteractive` strategy for static-route-compatible prefetching
  - Tuned default motion tokens (fast: 80ms, normal: 150ms, slow: 200ms) and replaced hardcoded CSS durations with theme variables

- 58fb392: Rename translation-facing APIs from `translations` to `i18n` across runtime types and helpers.
  Add CLI migration codemods to update existing projects to the new naming.
- e79f840: Separate published declaration files from runtime bundles to improve Vite compatibility

  - Move generated `.d.ts` files out of `dist/` into `dist-types/` across published packages
  - Stop emitting declaration maps in shared TypeScript config so `.d.ts.map` files are no longer published
  - Emit declarations only once per package to avoid unstable output when both `esm` and `cjs` builds write types
  - Update package `types` metadata, publish file lists, Turbo outputs, and publish artifact checks for the new layout
  - Verify the package layout works in Vite 7 without `optimizeDeps.exclude` workarounds for `c15t` and `@c15t/react`

- Updated dependencies [021ac99]
- Updated dependencies [5f30a3b]
- Updated dependencies [58fb392]
- Updated dependencies [e79f840]
- Updated dependencies [58fb392]
- Updated dependencies [60a51f1]
- Updated dependencies [372cf92]
  - c15t@2.0.0-rc.5
  - @c15t/translations@2.0.0-rc.5

## 2.0.0-rc.4

### Patch Changes

- Updated dependencies [06ee724]
- Updated dependencies [29819bc]
  - @c15t/translations@2.0.0-rc.4
  - c15t@2.0.0-rc.4

## 2.0.0-rc.3

### Patch Changes

- de6dd82: fix(ui): dark mode not being applied
- Updated dependencies [1c813bc]
- Updated dependencies [0f10f3e]
  - c15t@2.0.0-rc.3

## 2.0.0-rc.2

### Patch Changes

- 408df0e: feat: CMP ID now comes from backend, either inth.com when hosted or BYO CMP ID
  feat: Center the IAB Banner for better policy compliance
  feat: Improve doc comments around IAB
- e6bc5db: fix: update import paths from .css to .js for component styles
- 684bf2a: fix(ui): dialog width customization, disableAnimation preventing dialog from showing
- Updated dependencies [408df0e]
  - c15t@2.0.0-rc.2

## 2.0.0-rc.1

### Patch Changes

- 0bc4f86: fixed workspace resolving
- Updated dependencies [0bc4f86]
  - @c15t/translations@2.0.0-rc.1
  - c15t@2.0.0-rc.1

## 2.0.0-rc.0

### Major Changes

- 126a78b: https://c15t.com/changelog/2.0.0-rc.0

### Patch Changes

- Updated dependencies [126a78b]
  - c15t@2.0.0-rc.0
  - @c15t/translations@2.0.0-rc.0
