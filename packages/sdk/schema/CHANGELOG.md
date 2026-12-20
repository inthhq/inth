## @inth/sdk-schema@1.0.12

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

## @inth/sdk-schema@1.0.11

### Keep form input when importing the React banner from a subpath

Pages that import `ConsentBanner` from `@inth/react/consent-banner` or `@inth/react/components/consent-banner` now keep the server-rendered banner and any text visitors enter before hydration.

## @inth/sdk-schema@1.0.10

### See which SDK started consent

Open the Network tab in your browser and select `/v1/consent/init`. Cross-origin requests now include the package and version in `sdk` and the integration mode in `mode`. These query parameters keep the GET free of extra CORS preflights. Same-origin and server requests carry the same details in the `x-inth-sdk` request header.

When an SDK proxy forwards init, the header identifies the server adapter. A manifest fallback reports `manifest`. The Node client sends the header on its existing server requests.

### Keep form input when React and Next.js hydrate a page

`InthProvider` now preserves IDs generated by `useId()` during hydration. React also keeps the server-rendered consent banner while the engine loads. This prevents hydration errors that could clear text a visitor had already entered.

## @inth/sdk-schema@1.0.9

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

## @inth/sdk-schema@1.0.8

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

## @inth/sdk-schema@1.0.7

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

## @inth/sdk-schema@1.0.6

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

## @inth/sdk-schema@1.0.5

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

## @inth/sdk-schema@1.0.4

### Follow the page's colour scheme by default in `inth.js`

When `ui.colorScheme` is unset (or `null`), `inth.js` now follows the page's colour scheme instead of switching to dark mode from the visitor's OS preference. It reads explicit theme classes (`.dark`, `.inth-dark`, `.light`) and attributes (`data-theme`, `data-color-scheme`, `data-bs-theme`, `data-mode`) on `<html>` and `<body>`, computed CSS `color-scheme`, and painted page background luminance, defaulting to light on an unstyled canvas. Pass `ui: { colorScheme: 'system' }` to follow `prefers-color-scheme` directly.

### Follow the page's colour scheme by default across all web SDKs

- Shared page colour-scheme detection (`watchPageColorScheme` / `resolvePageDarkMode`) now lives in `@inth/sdk/ui/utils/color-scheme` and powers `setupColorScheme(undefined)` across React, Next.js, TanStack Start, Vue, Nuxt, Svelte, Solid, Angular, Astro, and `inth.js`.
- Sites that use `data-theme`, `data-color-scheme`, `data-bs-theme`, `data-mode`, CSS `color-scheme`, or a dark `<body>`/`<html>` background are now detected automatically alongside `.dark`.
- `@inth/astro` no longer defaults `colorScheme` to `'system'`; leaving `colorScheme` unset follows the page's colour scheme instead of flipping light sites to dark mode under OS dark mode. Pass `colorScheme: 'system'` to follow `prefers-color-scheme` directly.

## @inth/sdk-schema@1.0.3

### Keep a static-banner choice made just before a reload

On a Vue, Svelte, React or Astro site with the build-time static banner, a visitor who tapped Accept or Reject and reloaded within about two seconds could get the banner back with no choice saved. This happened mostly on slow phones. The choice was still in storage, waiting to be saved, but the static banner didn't check there. Now it does: the banner steps aside and the consent engine loads at once and applies the choice. Rebuild your site to pick up the change, because the check runs in the inline script the build writes into your HTML.

### Split the script tag into a thin boot shell and per-container packs

`inth.js` and `inth.hosted.js` now ship as a 15.4 KiB brotli boot shell with separate per-container stylesheets (`inth.card.js`, `inth.strip.js`, `inth.pill.js`, and `inth.drawer.js`), moving the full consent engine into `inth.engine.js` to load on demand when a visitor interacts, opens Customize, or hits a feature outside the stock first-layer choice banner. Returning visitors resolve synchronously from `localStorage` with zero network requests, and the shell consumes pre-attached init data and prepended container parts so a single script response can render the first-layer prompt.

## @inth/sdk-schema@1.0.2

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

## @inth/sdk-schema@1.0.1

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

## @inth/sdk-schema@1.0.0

### Inth consent SDK 1.0

First stable release of `@inth/sdk`, `@inth/react`, `@inth/nextjs`, `@inth/tanstack-start`, `@inth/vue`, `@inth/nuxt`, `@inth/svelte`, `@inth/astro`, `@inth/angular`, `@inth/integrations`, and `@inth/node` on the `latest` npm dist-tag.

- **Web SDKs and script tag:** shared consent engine, folding `ConsentBanner`, `PrivacyChoicesLink`, server-resolved first paint, inline manifest wording, IAB TCF 2.4, GPP, and policy-controlled surface appearance (including `appearance.footer`).
- **Integrations and `remoteScripts`:** 70+ consent-gated vendor loaders with Google Consent Mode v2, early inline start for returning visitors, and deferred engine loading.
- **Storage and WebMCP:** single steady-state `inth` cookie and `localStorage` entry (with lazy upgrade from v3 records) and built-in WebMCP consent tools (`webMCP: false` to disable).
- **Server client (`@inth/node`):** consent checks, user linking, and identity tokens for Node.js 20.3+, Vercel Functions, and Cloudflare Workers.

## @c15t/schema@3.1.1-canary.0 (canary)

### Add Japanese, Thai, Malay, Vietnamese, Turkish and six Indian languages

`@c15t/translations` now ships consent copy for Japanese (`ja`), Thai
(`th`), Malay (`ms`), Vietnamese (`vi`), Turkish (`tr`), Tamil (`ta`),
Telugu (`te`), Marathi (`mr`), Kannada (`kn`), Malayalam (`ml`) and Punjabi
in Gurmukhi script (`pa`).

Import one with `@c15t/translations/<code>`, or load them all with
`@c15t/translations/all`. `manifest()` loads them on demand like the other
languages, and the backend serves them from `/init`.

### Rewrite npm descriptions for search

npm search scores a phrase in the description far above the same words in
keywords or the README. Each package description now names the phrases
people search for that package: "cookie banner", "cookie consent manager",
"consent management platform" and "Google Consent Mode v2" on `c15t`,
"React cookie banner" on `@c15t/react`, "Vue cookie consent" on `@c15t/vue`,
and so on. `c15t` keeps "The open standard for cookie banners". Supporting
packages describe their role in c15t instead of repeating the main
package's phrases. Keyword lists are shorter. No code changes.

### Add Arabic, Bangla, Haitian Creole, Korean, Russian, Urdu and Yiddish

`@c15t/translations` now ships consent copy for `ar`, `bn`, `ht`, `ko`,
`ru`, `ur` and `yi`. Along with the existing Spanish, Chinese, Italian,
Polish and French, that covers the 12 languages New York State's language
access law names for state agencies.

Import one with `@c15t/translations/<code>`, or load them all with
`@c15t/translations/all`. `manifest()` loads them on demand like the other
languages, and the backend serves them from `/init`.

Arabic, Urdu and Yiddish render right to left.

## @c15t/schema@3.1.0

### Clearer npm descriptions and keywords

Each package's npm description now says what it does in the words people
search for, such as cookie consent, cookie banner, GDPR, Google Consent Mode v2
and IAB TCF. Keywords add common search terms while preserving existing
framework, brand and integration terms. The schema and UI packages now link
to their directories in the repository. Framework, browser and core READMEs
now explain how consent policies handle GDPR and other privacy laws before
the setup instructions.

### Support Google Additional Consent

IAB TCF setups can pass consent to Google ad tech providers that are not on
the Global Vendor List. List their Google ATP IDs in the manifest's
`iab.additionalConsent.providers`: the self-hosted backend loads their names
and privacy policies like the vendor list, caches them and sends them in
`/init`, and framework servers and browsers that resolve `/init` from the
manifest load them the same way. Setups without such a backend can pass
`additionalConsent.providers` to the browser instead. The React, Vue, Svelte
and script-tag preference centres show each provider with its privacy policy
and a consent switch, and the banner's partner count includes them.

`__tcfapi` returns an Additional Consent v2 string as `addtlConsent` beside
`tcString`, for example `2~89~dv.2572`. A provider counts as consented only
when its switch is on and the visitor consented to TCF purposes 1, 3 and 4.
c15t stores the string in the `addtl_consent` cookie and localStorage entry
with the TC String, restores it for returning visitors, and removes it when it
withdraws the TC String. Consent saves send it with the TC String, and the
self-hosted backend records it in a new `consent.addtlConsent` column. Run the
backend migrations to add the column. Provider names and policy links load from
`https://gvl.inth.app/additional-consent` unless an endpoint is configured.
The backend keeps serving the last list it loaded when that endpoint fails.

`IABPreferenceCenterTranslations.vendorList` gains two required keys,
`adTechProvidersHeading` and `adTechProvidersNotice`, translated for every
built-in locale. Custom translation sets need both.

## @c15t/schema@3.1.0-canary.0 (canary)

### Support Google Additional Consent

IAB TCF setups can pass consent to Google ad tech providers that are not on
the Global Vendor List. List their Google ATP IDs in the manifest's
`iab.additionalConsent.providers`: the self-hosted backend loads their names
and privacy policies like the vendor list, caches them and sends them in
`/init`, and framework servers and browsers that resolve `/init` from the
manifest load them the same way. Setups without such a backend can pass
`additionalConsent.providers` to the browser instead. The React, Vue, Svelte
and script-tag preference centres show each provider with its privacy policy
and a consent switch, and the banner's partner count includes them.

`__tcfapi` returns an Additional Consent v2 string as `addtlConsent` beside
`tcString`, for example `2~89~dv.2572`. A provider counts as consented only
when its switch is on and the visitor consented to TCF purposes 1, 3 and 4.
c15t stores the string in the `addtl_consent` cookie and localStorage entry
with the TC String, restores it for returning visitors, and removes it when it
withdraws the TC String. Consent saves send it with the TC String, and the
self-hosted backend records it in a new `consent.addtlConsent` column. Run the
backend migrations to add the column. Provider names and policy links load from
`https://gvl.inth.app/additional-consent` unless an endpoint is configured.
The backend keeps serving the last list it loaded when that endpoint fails.

`IABPreferenceCenterTranslations.vendorList` gains two required keys,
`adTechProvidersHeading` and `adTechProvidersNotice`, translated for every
built-in locale. Custom translation sets need both.

## @c15t/schema@3.0.0

### c15t v3

c15t v3 is stable and published under the `latest` tag. See the
[3.0.0 changelog](https://c15t.com/changelog/3.0.0) for new features, breaking
changes and upgrade guides.

## @c15t/schema@3.0.0-alpha.9 (alpha)

### Smaller first load for offline mode and the trigger

Shrink the first-load bundle for offline mode and the consent trigger. `recommendedPolicyRules()` no longer pulls every policy preset into the bundle. In a Vite build of an app that uses `offline()`, this saves 6.5 to 7.7 KB gzip, depending on the page, with or without `policyRules`. Turbopack already dropped the unused presets. `ConsentDialogTrigger` now loads its DevTools toolbar only when `<ConsentDevTools>` is mounted, which saves about 0.5 to 1 KB gzip for apps without DevTools. With DevTools mounted, the trigger still switches to the toolbar without waiting for a request.

## @c15t/schema@3.0.0-alpha.8 (alpha)

### Send cross-origin `/init` without a CORS preflight

A browser calling a backend on another origin no longer waits for an
`OPTIONS` preflight before `GET /init`. On a first visit that saves a round
trip before the banner shows, about 150 ms on desktop and more on mobile.

The client version, policy contract, country, region and GPC overrides and
the experiment arm now travel as query parameters instead of `x-c15t-*`
headers: `v`, `contract`, `country`, `region`, `gpc` and `experiment`, as in
`/init?v=3.0.0&country=GB`. `Accept-Language` stays a header. The hosted
transport, the inline prefetch script, the early init in Next.js and the IAB
vendor-list reference all build the same request. Server-to-server init calls
keep the headers.

The journey parameters lose their prefix too: `c15tJourney`,
`c15tJourneyScope` and `c15tStored` are now `journey`, `journeyScope` and
`stored`, on both `/init` and `POST /subjects`. `@c15t/backend` still reads the
old names from `3.0.0-alpha.8` and `alpha.9` clients.

c15t reserves these names on an init URL. If a custom `initURL` already
carries one, c15t replaces it with its own value, so each name appears once.

`/init` now defaults to `credentials: 'same-origin'`: it reads and sets no
cookie, so a cross-origin init no longer sends one. Saves still default to
`'include'`. An explicit `credentials` option still applies to both.

`@c15t/backend` reads the new parameters first and the old headers second, so
older clients keep working. `GET /init` now answers any origin with
`Access-Control-Allow-Origin: *` and no credentials, and keeps reflecting a
trusted origin with credentials for older clients. Consent saves and every
other route still answer only `trustedOrigins`. Same-origin init routes in the
framework adapters read the parameters too.

Upgrade the backend before or together with the clients. A backend that
predates this release ignores the parameters: it serves current clients
without contract negotiation, overrides, experiment attribution or journey
ids, and it blocks their `/init` for an origin outside `trustedOrigins`.

A caller-supplied `headers` option on the hosted transport is still sent as
headers. In a browser, any of them except `accept-language` brings the
preflight back. If your edge strips incoming `x-c15t-*` headers, strip
`country`, `region` and `gpc` from `/init` requests too.

## @c15t/schema@3.0.0-alpha.7 (alpha)

### Link a page's `/init` to the save that follows

c15t now sends a random journey id on `GET /init` and `POST /subjects` as query
parameters (`c15tJourney`, `c15tJourneyScope`, plus `c15tStored` on `/init`).
Session reports gain `journey: { id, scope, storedChoice, prompt, domain }`, so
a backend can link a page load to the choice that follows without
fingerprinting or extra requests.

Set `journey` to choose how long the id lives: `'page'` (default, in memory),
`'tab'` (in `sessionStorage` while a prompt is due, on pages the browser
resolves) or `false`. In Next.js set it in `defineConsentConfig`; in TanStack
Start pass it to both `resolveConsent` and `ConsentRoot`. Vue, Svelte, Astro and
the script tag use `'page'` for now.

Request URLs now carry a query string. If you pass `hosted()` a `fetch` that
routes on the exact URL, match the path instead.

## @c15t/schema@3.0.0-alpha.6 (alpha)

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

### Verified identity links

`GET /subjects?externalId=` and `GET /consents/check` now count only verified links between a subject and your user ID. A link is verified by an API key, or by an `identityToken` from `createIdentityToken` in `@c15t/node-sdk`, passed to `identify({ externalId, identityToken })` and checked against the new `identityToken.signingKey` option.

- `GET /consents/check` requires an API key, so `consents.check` moves to the node-sdk client created with `apiKey`.
- Existing links, including those made by v2, stay unverified until relinked.
- Migration 8 adds `subject.verifiedExternalId`.

## @c15t/schema@3.0.0-alpha.5 (alpha)

### Report who runs the backend as `window.c15t.hosting`

`c15tInstance()` takes a `hosting` option, `'self-hosted'` by default or `'inth'` on Inth's platform. `/init` and `/manifest` report it, and the browser exposes it as `window.c15t.hosting` and the snapshot's `hosting`. It is not signed, so treat it as a debugging signal.

### Generate consent manifests during application builds

Add opt-in build-time manifest snapshots for Next.js, TanStack Start, Astro,
Nuxt and Vite apps. Build plugins take `backendURL` and fetch its `/manifest`.
Server helpers and consent routes resolve from the snapshot without fetching
an upstream manifest. Geography, language, privacy signals and stored consent
still resolve per visitor.

Snapshots stay fixed until the next build. Use runtime fetching for policy
updates that must apply without a rebuild. A manifest fetch failure or
invalid snapshot fails the build. Consent saves, session reports and IAB
vendor lists still call the backend.

Svelte's framework-free `resolveConsent` also accepts a snapshot. Both Svelte
server helpers take a background-work callback to keep session reports alive
on serverless hosts without `waitUntil`.

Next.js runtime manifest requests use the App Router Data Cache with a
300-second revalidation. `manifestRevalidateSeconds: false` skips that cache
instead of caching indefinitely.

## @c15t/schema@3.0.0-alpha.4 (alpha)

### Send the consent model as `model` on save

The `/subjects` save body names the consent model `model`, the same name the rest of the v3 API uses. It was `jurisdictionModel`, the last v2 jurisdiction name on the v3 wire.

- `@c15t/core` and the native iOS and Android cores send `model`.
- The backend reads `model` and still accepts `jurisdictionModel` from 2.x clients. When a save carries both, `model` wins.
- `postSubjectInputSchema` adds `model` and marks `jurisdictionModel` deprecated.

The backend only reads this field when a save has no policy decision. Deploy this backend with these clients: an older v3 alpha backend ignores `model`, so its consent records for such saves have no model.

### Remove the v2 `jurisdiction` label and `disableGeoLocation`

v3 decides consent from policy rules, so the regulation label v2 derived from a fixed country table (`GDPR`, `CCPA`, `NONE` and so on) is gone from the API.

- `/init` responses and session reports no longer carry `jurisdiction`, so `sessions.onReport` no longer receives it. Read the matched policy from `policyResolution`, or the report's `policy`, `country` and `region`.
- `@c15t/schema` removes `jurisdictionCodes`, `jurisdictionCodeSchema`, `JurisdictionCode` and `checkJurisdiction`. `@c15t/core` and `c15t` remove the unused `LocationInfo`, `ConsentBannerResponse` and `JurisdictionCode` types.
- The `disableGeoLocation` manifest option is removed. To show every visitor the same banner, configure one policy rule with `match: { isDefault: true }`; the browser resolves it without a location. To test a region's rule, set the country in the client's `overrides`, for example `overrides: { country: 'US' }`.
- The `/init` translations schema is now one shape with optional keys. `completeTranslationsSchema`, `partialTranslationsSchema` and the `partial*` section schemas are removed, along with the deprecated `frame` key, which the backend already folds into `consentGate`. `titleDescriptionSchema` now accepts a pair with `title` or `description` missing, so its inferred type has both fields optional.
- The backend still accepts `jurisdiction` in a save request from a 2.x client and ignores it. Policy snapshot tokens no longer carry the claim, and tokens that still do are accepted.
- Migration 7 makes `runtimePolicyDecision.jurisdiction` nullable; new decisions store `null` and 2.x rows keep their value. Apply it with `@c15t/cli self-host migrate --apply` before deploying this backend.

## @c15t/schema@3.0.0-alpha.3 (alpha)

### Resolve a relative backendURL against the request, not forwarding headers

A relative `backendURL` or `manifestURL` no longer resolves against client-controlled forwarding headers. The server helpers previously built the backend origin from `x-forwarded-host`, `x-forwarded-proto` or `referer` when present, so a request that set them could make the server send its `/init` or manifest request, with the request's cookies and forwarded headers, to another host.

A relative URL now resolves against the URL the framework resolved the request under (`event.url` in SvelteKit, `request.url` in Next.js route handlers, TanStack Start and Astro), or against the `host` header where no request URL exists (Next.js `resolveConsent`, `fetchSSRData`). A bare `host` resolves over `https` for a domain name and over `http` for `localhost`, an IP address, or a single-label host such as `app:3000`. The `referer` header is no longer used.

Apps behind a proxy that sets forwarding headers and drops incoming ones can opt back in with `trustForwardedHeaders: true` on SvelteKit `loadConsent` and `resolveConsent`, Next.js `resolveConsent`, `createNextConsentRouteHandlers` and `createPagesApiHandlers`, and `@c15t/react/server` `fetchSSRData` and `normalizeBackendURL`, matching the existing TanStack Start option. The rule lives in `resolveRequestBackendURL` and `resolveRequestOrigin`, new exports of `@c15t/core/server`, which every server adapter now shares. With the option set, the forwarded host and the forwarded scheme apply independently, so a proxy that keeps `host` and only sets `x-forwarded-proto` or `x-forwarded-ssl` still decides the scheme.

The SvelteKit and `@c15t/react/server` helpers also stop passing the client's `forwarded`, `x-forwarded-host` and `x-forwarded-proto` headers to the backend, including when `forwardHeaders` names them in SvelteKit. `extractRelevantHeaders` in both packages leaves them out unless called with `{ trustForwardedHeaders: true }`. `fetchSSRData` still makes its `/init` request when those headers are the only ones besides `host`; it just does not forward them.

`resolveBackendURL` from `@c15t/schema/types` is deprecated in favor of `resolveRequestBackendURL`. It now follows the same rule by default: it reads only the `host` header, and ignores `x-forwarded-*` and `referer` unless its new third argument is `{ trustForwardedHeaders: true }`, which restores the previous resolution order. The forwarded values are now validated like `host`: the first entry of a comma-separated list is used, a scheme other than `http` or `https` is ignored, and a host that is not a bare authority resolves to `null`.

### Update documentation links

Point documentation links in CLI prompts and errors, runtime warnings, TSDoc, package READMEs and package homepages at the current c15t.com docs pages. The old addresses led to pages that were moved or removed.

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

### Count each experiment arm's visitors through `/init`

The backend now learns which arm a visitor runs before they choose, so a dashboard can compute an opt-in rate per arm without any analytics setup. While a visitor has no stored choice, `/init` carries their arm in an `x-c15t-experiment: <id>=<arm>` header, and the backend adds `experiment: { id, arm }` to that request's session report. Manifest-mode renders and init routes put it on the report they send to `POST /sessions`. A visitor who already chose is not counted, because they are not shown the banner.

On a server-rendered page, pass the experiment with the visitor's arm to `resolveConsent({ experiment: { ...bannerShape, arm } })` in `c15t/next`, `@c15t/tanstack-start` and `@c15t/svelte`. The server sends only `{ id, arm }` to the backend, and the returned state carries the experiment to the client, so the provider needs no `experiment` option of its own. A streamed (unawaited) state arrives after the provider mounts, so pass the experiment to the client too; the provider warns in development when you forget. Astro and Nuxt send the arm they rendered on their own. `@c15t/schema` exports `CONSENT_EXPERIMENT_HEADER`, `formatExperimentHeader` and `parseExperimentHeader`, and the session report schema gains an optional `experiment`.

The `choice:recorded` kernel event and `onChoiceRecorded` payload now include `uiSource` and `consentAction`, and `onSurfaceShown` and `onChoiceRecorded` carry the arm, so forwarding experiment events to GTM, PostHog or any other tool is one callback.

Opt-out experiments are measurable too. The `notice:dismissed` kernel event now carries `surface`, `timeToDecisionMs` and `experiment`. The surface is the snapshot's `activeUI`, so a programmatic `dismissNotice()` with no prompt open reports `surface: 'none'` and no timing, the same as a programmatic `save()`.

Dev-tools show the assigned experiment arm and the first impression time of each surface on the Policy tab.

### Rename the remaining `frame` names to `consentGate`

**Breaking.** `ConsentGate` was called `Frame`, and several names still said so. They now say `consentGate`:

- The translations section `frame` is now `consentGate` (`consentGate.title`, `consentGate.actionButton`, `consentGate.policyBlocked`, `consentGate.loading` and `consentGate.error`) in every bundled language, in `CompleteTranslations` and `Translations`, in the `/init` response schema, in `@c15t/backend` responses and in the React Native translation types. `FrameTranslations` is now `ConsentGateTranslations`, and the old name stays as a deprecated alias.
- The stylesheet `@c15t/ui/styles/components/frame` is now `@c15t/ui/styles/components/consent-gate`, and its custom properties are `--consent-gate-*` instead of `--frame-*`.
- The placeholder's test ids are `consent-gate-placeholder` and `consent-gate-button` instead of `frame-placeholder` and `frame-open-dialog`. Its title now has `consent-gate-title`.

Copy under the old key still works. When custom translations, `i18n.messages`, stored copy or an older backend's `/init` response has `frame`, c15t reads it as `consentGate`, with `consentGate` winning key by key when both are set, and logs a warning once outside production. `@c15t/translations` exports the conversion as `migrateLegacyTranslationKeys`. The `frame` stylesheet subpaths stay as deprecated aliases of `consent-gate` for this alpha.

`theme.slots` has a `consentGate` family for the placeholder: `consentGate` for the card, `consentGateTitle` and `consentGateButton`. React, Next.js, TanStack Start, Vue and Svelte apply them. React and Vue also take the same parts as `components['consent-gate'].root`, `.title` and `.button`, and `components` wins where both set an attribute. `consentGateButton` applies on top of `buttonPrimary`.

### One tenant setting, refused when it is unsafe, and recovery for visitors whose subject ID another tenant holds

A self-hosted backend now names its tenant in one place: the instance's `tenantId`. `manifest.tenantId` is removed from the backend configuration. It never scoped a database query, but it did scope policy snapshot tokens when the instance had no `tenantId`, so a config that set only that one issued tokens for a tenant while writing every consent with a null tenant. Built manifests no longer carry it. `ConsentManifest.tenantId` stays on the wire type for other manifest producers.

`c15tInstance` and `createApp` check the tenant when the instance is built. They throw when `tenantId` is empty, padded with whitespace or not a string (a `null` from a JavaScript config used to scope every query to `tenantId = NULL`, which matches nothing), and when the config still sets `manifest.tenantId`, rather than ignoring it. The new `requireTenantId: true` option makes a missing `tenantId` throw too. Set it on every instance that shares a database with other tenants. Without it, an instance whose tenant lookup returned `undefined` starts in the single-tenant scope and writes consents with a null tenant, which the tenant that owns them never reads.

Subject IDs are chosen by the browser and are unique across the whole database. A save naming a subject ID that another tenant holds was answered `400 CONFLICT`, on every save, with no way for the visitor to recover. It is now `409 SUBJECT_CONFLICT`. `@c15t/core` responds by giving the visitor a new subject ID, moving any queued saves to it, and sending the choice once more. Every open tab moves to the same new ID. A consent recorded again with different receipts, purposes or vendor grants is now `409 CONFLICT` instead of `400`. The hosted and manifest transports treat both as permanent refusals, so the kernel no longer replays them from its queue.

### Migration

- Remove `tenantId` from the backend's `manifest` block and set it on the instance. If the instance already sets the same value, delete the manifest one. If it set only `manifest.tenantId`, the instance has been writing rows with a null tenant: setting `tenantId` scopes it to that tenant, and those rows stop appearing in its reads.
- Code that matched `400` with `cause.code: 'CONFLICT'` from `POST /subjects` should expect `409`, and `SUBJECT_CONFLICT` for a subject ID held by another tenant. `PUT /legal-documents` conflicts are still `400 CONFLICT`.
- A manifest built from a config that set `tenantId` gets a new `revision`, so cached manifests refresh once.

### Index experiment attribution and summarise choices per arm

Summarise banner experiments from the backend. Migration `6-experiment-attribution` adds `experimentId`, `experimentArm` and `timeToDecisionMs` columns to `consent`, indexed on `(tenantId, experimentId, experimentArm)`, and `POST /subjects` fills them from `metadata.experiment` and `metadata.timeToDecisionMs` while leaving `metadata` untouched. Values over 128 characters or malformed are dropped rather than failing the save. `GET /experiments/:id/summary` (API key) returns `arms: [{ arm, choices, byAction, bySurface, medianTimeToDecisionMs }]`, choices per arm split by stored `consentAction` (`byAction` always carries `accept_all`, `reject_all`, `opt_out`, `custom` and `unknown`) and `uiSource`, with the median time to decision, filtered by `from`, `to` and `domain`; the response is validated against the new `experimentSummaryOutputSchema` in `@c15t/schema`, and `@c15t/node-sdk` exposes it as `client.experiments.summary(id, { from, to, domain })`. The summary counts choices; the visitors each arm was owed to arrive on the session reports `/init` produces, so an opt-in rate divides the two.

### Replace the Node.js client with `createC15tClient`

`@c15t/node-sdk` has a new client. Create it with `createC15tClient({ baseUrl, apiKey })`. Every method resolves to `{ ok: true, data }` or `{ ok: false, error }` and never rejects, and `error.code` is typed per method. Input is checked before anything is sent, response dates are `Date` objects, and calls retry network errors, timeouts and 408, 429, 500, 502, 503 and 504, honouring `Retry-After`. A client created without `apiKey` has no `subjects.list`, `experiments.summary` or `legalDocuments.publish`. New methods: `manifest()` and `legalDocuments.publish()`. `@c15t/node-sdk/testing` exports `createMockC15tClient`, `ok` and `err`.

`patchSubjectOutputSchema` in `@c15t/schema` now matches what the backend sends: it drops `success` and adds `subject.identityProvider`.

### Breaking changes

- `c15tClient()` and the `C15TClient` class are removed. Use `createC15tClient()`.
- The client no longer reads `C15T_API_URL`, `C15T_API_TOKEN` or `C15T_DEBUG`. Pass `baseUrl` and `apiKey`.
- `token` is now `apiKey`, `timeout` is `timeoutMs`, and `retryConfig` is `retry`. `prefix` and `debug` are removed; put the path in `baseUrl` and use `onEvent` for logging.
- The flat methods (`getSubject`, `checkConsent`, `patchSubject` and the rest) and `client.meta` are removed. Use the namespaced methods and `status()` and `init()`.
- `subjects.patch` is now `subjects.identify`, and returns `{ subject }` without `success`.
- `consent.check({ externalId, type: 'a,b' })` is now `consents.check({ externalId, types: ['a', 'b'] })`. `subjects.get` takes `{ types }` the same way.
- `ResponseContext` and its `unwrap`, `unwrapOr`, `expect` and `map` are replaced by result objects and the `unwrap(result)` helper. The `throw`, `onSuccess` and `onError` call options are removed.
- `C15TError` and `isC15TError` are now `C15tError` and `isC15tError`.
- `$fetch`, `fetcher`, `resolveUrl` and `createResponseContext` are no longer exported. Pass `fetch` to the client instead.
- `createMockClient`, `createMockResponse` and `createMockErrorResponse` are replaced by `createMockC15tClient`, `ok` and `err`.

See [Migrate to v3](https://c15t.com/docs/upgrade-v3#update-the-nodejs-sdk) for the full mapping.

Consent checks reject malformed results or missing requested policy types as `UNEXPECTED_RESPONSE`. Non-serializable request bodies and invalid per-call timers return `INVALID_INPUT`. Timeouts accept integers from 1 to 2147483647 milliseconds; retry delays accept integers from 0 to 2147483647. Invalid client settings throw `C15tConfigurationError`. Unknown stale-policy reasons are exposed as `undefined`.

Reject impossible calendar dates before publishing legal documents or querying experiment summaries. Manifest responses require schema version 2, a string revision and a supported branding value; invalid responses return `UNEXPECTED_RESPONSE`.

### Support IAB TCF 2.4

c15t now follows TCF 2.4 and TCF Policies v5.0.b. Existing TC strings stay valid.

- The IAB preference centre shows Features in their own section with the IAB standard text and no controls. Special Purposes stay locked.
- `__tcfapi` TC data includes `vendor.disclosedVendors`.
- `isServiceSpecific` is deprecated. TC strings always set IsServiceSpecific=1.
- Vendors that declare only Special Purposes no longer get a legitimate interest bit.
- GVL schemas keep unknown fields, so `standardTexts` survives the backend cache.

### Migration

Headless IAB UIs: `resolveIABDialogDisplayModel` now returns Features in `featureRows` instead of `essentialRows`. Render them without a control, under `featuresStandardText` or your `features.description` translation when it is `null`.

## @c15t/schema@3.0.0-alpha.2 (alpha)

### Record consent saves replayed after the policy token expired

A save that fails in the browser is queued and replayed on the next page load or when the browser comes back online, for up to 7 days, with the original click time and policy snapshot token. The self-hosted backend's tokens expire after 30 minutes, so a replay after that was refused with `409 POLICY_SNAPSHOT_INVALID` and the choice stayed in the browser only. The queue then retried it until its 10 attempts ran out.

The backend now records a late save when the token was valid at the save's `givenAt`: the signature, issuer and tenant audience verify, `givenAt` is within the token's lifetime (with 10 minutes of slack for the visitor's clock), the request arrives within `policySnapshot.replayWindowSeconds` of expiry (default 7 days; `0` turns it off), and the manifest still has the policy the token names under the same fingerprint. The record keeps `givenAt` as sent and gets `runtimePolicySource: 'snapshot_token_replayed'`. Saves that arrive while their token is valid are unchanged.

Refusals are now specific. A choice made after the token expired, or a replay after the window, is `409 POLICY_SNAPSHOT_EXPIRED`. A token naming a policy that has since changed is `422 STALE_POLICY` with reason `policy-changed`, live or late, so a choice is never recorded against a policy the visitor didn't see. A token that doesn't verify is still `409 POLICY_SNAPSHOT_INVALID`.

`@c15t/core`'s hosted and manifest transports throw a `ConsentSaveRejectedError` for these refusals, and the kernel drops the save instead of queueing or retrying it. The choice stays recorded in the browser. Queued older saves for the same categories are dropped too, so a grant queued while offline can't replay after the visitor's newer choice was refused. `save:replayed` events carry the backend's code in `rejected`. A custom transport can throw `ConsentSaveRejectedError` to get the same behaviour; `isConsentSaveRejection()` checks for one. Both are exported from `@c15t/core` and `@c15t/core/transports`.

### Migration

- Code that reads consent records and switches on `runtimePolicySource` should handle `snapshot_token_replayed`.
- Code that matched `409 POLICY_SNAPSHOT_INVALID` from `POST /subjects` should also expect `409 POLICY_SNAPSHOT_EXPIRED` and `422 STALE_POLICY` with reason `policy-changed`.
- To keep refusing every save that arrives after its token expired, set `policySnapshot.replayWindowSeconds: 0`.

### Keep policy pack resolution out of client bundles

The React provider and the core runtime resolved their disabled-mode policy with `resolvePolicyRules` when they loaded, so every page validated a rule and computed three SHA-256 fingerprints on startup, and every client bundle carried the policy validator and the hashing code. The kernel's policy wire reader also shared a module with `resolvePolicyRules`, which pulled in the same code. The disabled resolution is now a constant, pinned by a test to what the resolver returns, and `@c15t/schema/types` exports the wire reader and resolved-rule checks from their own modules. In a Next.js 16 production build of the App Router setup, first-load JavaScript drops by 17,665 bytes (5,313 bytes gzip). Every public export keeps its name and behavior.

## @c15t/schema@3.0.0-alpha.1 (alpha)

### Fix declaration imports for Node16 and NodeNext

Fix declaration imports for TypeScript consumers using Node16 or NodeNext resolution. Preserve explicit JavaScript filenames so exported APIs retain their types without requiring `skipLibCheck`.

### Session reports from manifest mode

A host that resolves init from a cached manifest never calls `/init`, so the backend could not count the visitors it served. Every server-side resolution now sends `POST /sessions` to the backend after the fact, server-to-server and detached from the response: the Next.js, TanStack Start, SvelteKit, Nuxt and Astro init routes, and the Next.js, TanStack Start and Astro render-time prefetches. The report carries the manifest revision, the matched policy, the jurisdiction, country, region, language and GPC signal. The visitor's user agent travels as `User-Agent` and the visitor's single client address on a dedicated `X-C15T-Client-IP` header, which the backend masks and records under its `ipAddress` settings; the forwarding chain itself is not sent, and neither are cookies. The browser makes no request.

`@c15t/backend` adds the `POST /sessions` route and a `sessions.onReport` option. Reports are written to the request's wide event and handed to the sink; nothing is stored. The backend's own `/init` emits the same event, so one sink sees hosted and manifest traffic alike.

Reports are handed to the same `onBackgroundRevalidate` hook as a background manifest refresh, so a host that already passes `after` or a platform `waitUntil` needs no change. `resolveConsent` in `@c15t/nextjs/server` gains `waitUntil` for the App Router. Set `reportSessions: false` on any adapter to send none. `createManifestTransport` in `@c15t/core` gains a `report` option; `@c15t/schema` adds `consentSessionReportSchema` and `buildConsentSessionReport`.

### Granular consent

Grant a category and still turn one vendor off, outside IAB TCF. Declare vendors with the `vendors` option or the backend manifest, then name them with `vendor` on scripts and network rules and `data-vendor` on iframes. A target loads when its category passes and its vendor is not off; `alwaysLoad` scripts see the result in their callbacks.

The preference centers in React, Next.js, TanStack Start, Vue, Nuxt and Svelte list each category's vendors with a switch per vendor. Switches edit the draft and record on Save, disable while the category is off, and clear on Accept all and Reject all. React adds `useVendorDraft`, `useVendorAllowed`, `useDeclaredVendors` and `useVendorChoice`; `useConsentDraft` gains `vendors` and `setVendor`; the Svelte manager state gains `selectedVendors` and `setSelectedVendor`.

Denials persist in a `<storageKey>-vendors` cookie and localStorage entry and reach the backend as `vendorChoice`. Migration `4-vendor-choice` adds the column, so run the migrator before deploying. A denial has no expiry and does not delete cookies the vendor already set.

Also fixed: the Vue preference center rendered its switches and category rows unstyled in Nuxt, and the Vue and Svelte category description colour differed from React's.

# @c15t/schema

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
  - @c15t/translations@3.0.0-alpha.0

## 2.3.0

### Minor Changes

- 184b491: Read the [c15t 2.3.0 changelog](https://c15t.com/changelog/2.3.0) for the complete release notes and upgrade context.

## 2.3.0-canary-20260930161603

### Minor Changes

- 808ece2: Support IAB TCF 2.4 and TCF Policies v5.0.b.

  - `IABConsentDialog` shows Features in their own section with the IAB standard text and no controls. Special Purposes stay locked.
  - `__tcfapi` TC data includes `vendor.disclosedVendors`.
  - `isServiceSpecific` is deprecated. TC strings always set IsServiceSpecific=1.
  - Vendors that declare only Special Purposes no longer get a legitimate interest bit.
  - Decoding a TC string keeps vendor IDs above 1000.

  No migration needed. Existing TC strings stay valid.

### Patch Changes

- 9c613d4: Fix declaration imports for TypeScript consumers using Node16 or NodeNext resolution. Preserve explicit JavaScript filenames so exported APIs retain their types without requiring `skipLibCheck`.

## 2.2.0

### Minor Changes

- Read the [c15t 2.2.0 changelog](https://c15t.com/changelog/2.2.0) for the complete release notes and upgrade context.

## 2.1.1-canary-20260727202135

### Patch Changes

- 1d24803: Add Gujarati (`gu`) translations for cookie banner, consent dialog, and IAB TCF consent UI copy.
- 05b0abb: Add Hindi (`hi`) translations for cookie banner, consent dialog, and IAB TCF consent UI copy.
- 8c004cf: Improve generated OpenAPI request schemas for consent, subject, and legal-document endpoints.
- 16a1f82: Dependency audit for the next release: remove unused `@orpc/*` dependencies from `@c15t/backend` and `@c15t/node-sdk`, update runtime dependencies (hono 4.12.27, valibot 1.4.2, defu 6.1.7, jose 6.2.3, zod 4.4.3, zustand 5.0.14, xstate 5.32.4, and more), and force security floors for kysely (SQL injection fixes) and protobufjs via workspace overrides. Builds now use TypeScript 7 (native compiler) with rslib 0.23 for type checking and declaration emit; emitted types are semantically unchanged.
- 5406a8d: Match legal-document policy types (`privacy_policy`, `dpa`, `terms_and_conditions`) by prefix so suffixed variants like `terms_and_conditions_b2b` are accepted, letting multiple policies of one family be active at once. Unknown types are still rejected.
- ca7784f: Prevent duplicate consent records from concurrent identical submissions. Concurrent in-flight client saves with the same intent are coalesced, and backend submissions derive the consent primary key from tenant, subject, domain, policy, and `givenAt`, so identical requests collide on the key every deployed database already enforces. Scope legacy duplicate lookups to the current tenant, and reject timestamps outside JavaScript's representable `Date` range before deriving the ID.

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

## 2.0.1

### Patch Changes

- 748536a: Refine policy category scope handling.

## 2.0.0

### Major Changes

- 32617c9: Changelog available at https://c15t.com/changelog/2.0.0

## 2.0.0-rc.6

### Patch Changes

- 9579b62: Add token-first legal-document consent groundwork for `2.0`.

  - `c15t`: expand the unstable policy-consent input types so legal-document writes can prefer `documentSnapshotToken`, fall back to `policyHash`, and keep `policyId` only as a compatibility path.
  - `@c15t/backend`: update legal-document consent writes to resolve append-only consent against a verified document snapshot token when configured, or against a provided document hash when only lighter-weight release proof is available.
  - `@c15t/schema`: extend the subject consent schema and error shapes for legal-document snapshot tokens and hash-based legal-document resolution.

## 2.0.0-rc.5

### Patch Changes

- 3d5b0fd: Add legal-document snapshot support, persist document hashes on consent policies, and expose subject consent policy version/hash/effective-date metadata.

## 2.0.0-rc.4

### Patch Changes

- 1a724fc: fix(policy-packs): support multiple primary actions while keeping customize as the default primary action

  Expose `primaryActions` consistently across schema, backend, core, React, and dev-tools. Built-in preset and offline default policies keep `customize` as the default primary action, while custom policies can now mark multiple actions as primary.

## 2.0.0-rc.3

### Minor Changes

- 372cf92: feat(policy): add policy packs for declarative regional consent resolution

  Policy packs let you define regional consent rules once — c15t resolves the right policy automatically based on visitor location. Resolution follows fixed priority: region → country → fallback → default.

  - Built-in presets: `europeOptIn()`, `europeIab()`, `californiaOptOut()`, `californiaOptIn()`, `quebecOptIn()`, `worldNoBanner()`
  - Per-policy GPC support via `consent.gpc` field
  - Fallback policies (`match.fallback`) as a safety net when geo-location headers are missing
  - Material policy fingerprints for automatic re-prompting when consent semantics change
  - Policy validation with `inspectPolicies()` for catching misconfigurations before deployment
  - Snapshot tokens (signed JWT) for write-time consistency between `/init` and consent writes
  - Dev-tools match trace panel showing full resolution path

### Patch Changes

- cfe1b2e: feat: Add edge-compatible `/init` handler for running consent policy resolution at the edge

  - `c15tEdgeInit()` — drop-in `/init` replacement for Vercel Middleware, Cloudflare Workers, and Deno Deploy
  - `resolveConsent()` — lightweight synchronous resolver for custom consent cookie flows
  - `resolvePolicySync()` — synchronous policy matching without fingerprint computation
  - Refactored `/init` route to use shared `resolveInitPayload` (no behavior change)

- e79f840: Separate published declaration files from runtime bundles to improve Vite compatibility

  - Move generated `.d.ts` files out of `dist/` into `dist-types/` across published packages
  - Stop emitting declaration maps in shared TypeScript config so `.d.ts.map` files are no longer published
  - Emit declarations only once per package to avoid unstable output when both `esm` and `cjs` builds write types
  - Update package `types` metadata, publish file lists, Turbo outputs, and publish artifact checks for the new layout
  - Verify the package layout works in Vite 7 without `optimizeDeps.exclude` workarounds for `c15t` and `@c15t/react`

## 2.0.0-rc.2

### Patch Changes

- 408df0e: feat: CMP ID now comes from backend, either inth.com when hosted or BYO CMP ID
  feat: Center the IAB Banner for better policy compliance
  feat: Improve doc comments around IAB

## 2.0.0-rc.1

### Patch Changes

- 0bc4f86: fixed workspace resolving

## 2.0.0-rc.0

### Major Changes

- 126a78b: https://c15t.com/changelog/2.0.0-rc.0
