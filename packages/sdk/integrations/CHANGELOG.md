## @inth/integrations@1.0.12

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

## @inth/integrations@1.0.11

### Keep form input when importing the React banner from a subpath

Pages that import `ConsentBanner` from `@inth/react/consent-banner` or `@inth/react/components/consent-banner` now keep the server-rendered banner and any text visitors enter before hydration.

## @inth/integrations@1.0.10

### See which SDK started consent

Open the Network tab in your browser and select `/v1/consent/init`. Cross-origin requests now include the package and version in `sdk` and the integration mode in `mode`. These query parameters keep the GET free of extra CORS preflights. Same-origin and server requests carry the same details in the `x-inth-sdk` request header.

When an SDK proxy forwards init, the header identifies the server adapter. A manifest fallback reports `manifest`. The Node client sends the header on its existing server requests.

### Keep form input when React and Next.js hydrate a page

`InthProvider` now preserves IDs generated by `useId()` during hydration. React also keeps the server-rendered consent banner while the engine loads. This prevents hydration errors that could clear text a visitor had already entered.

## @inth/integrations@1.0.9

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

## @inth/integrations@1.0.8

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

## @inth/integrations@1.0.7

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

## @inth/integrations@1.0.6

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

## @inth/integrations@1.0.5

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

## @inth/integrations@1.0.4

### Follow the page's colour scheme by default in `inth.js`

When `ui.colorScheme` is unset (or `null`), `inth.js` now follows the page's colour scheme instead of switching to dark mode from the visitor's OS preference. It reads explicit theme classes (`.dark`, `.inth-dark`, `.light`) and attributes (`data-theme`, `data-color-scheme`, `data-bs-theme`, `data-mode`) on `<html>` and `<body>`, computed CSS `color-scheme`, and painted page background luminance, defaulting to light on an unstyled canvas. Pass `ui: { colorScheme: 'system' }` to follow `prefers-color-scheme` directly.

### Follow the page's colour scheme by default across all web SDKs

- Shared page colour-scheme detection (`watchPageColorScheme` / `resolvePageDarkMode`) now lives in `@inth/sdk/ui/utils/color-scheme` and powers `setupColorScheme(undefined)` across React, Next.js, TanStack Start, Vue, Nuxt, Svelte, Solid, Angular, Astro, and `inth.js`.
- Sites that use `data-theme`, `data-color-scheme`, `data-bs-theme`, `data-mode`, CSS `color-scheme`, or a dark `<body>`/`<html>` background are now detected automatically alongside `.dark`.
- `@inth/astro` no longer defaults `colorScheme` to `'system'`; leaving `colorScheme` unset follows the page's colour scheme instead of flipping light sites to dark mode under OS dark mode. Pass `colorScheme: 'system'` to follow `prefers-color-scheme` directly.

## @inth/integrations@1.0.3

### Keep a static-banner choice made just before a reload

On a Vue, Svelte, React or Astro site with the build-time static banner, a visitor who tapped Accept or Reject and reloaded within about two seconds could get the banner back with no choice saved. This happened mostly on slow phones. The choice was still in storage, waiting to be saved, but the static banner didn't check there. Now it does: the banner steps aside and the consent engine loads at once and applies the choice. Rebuild your site to pick up the change, because the check runs in the inline script the build writes into your HTML.

### Split the script tag into a thin boot shell and per-container packs

`inth.js` and `inth.hosted.js` now ship as a 15.4 KiB brotli boot shell with separate per-container stylesheets (`inth.card.js`, `inth.strip.js`, `inth.pill.js`, and `inth.drawer.js`), moving the full consent engine into `inth.engine.js` to load on demand when a visitor interacts, opens Customize, or hits a feature outside the stock first-layer choice banner. Returning visitors resolve synchronously from `localStorage` with zero network requests, and the shell consumes pre-attached init data and prepended container parts so a single script response can render the first-layer prompt.

## @inth/integrations@1.0.2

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

## @inth/integrations@1.0.1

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

## @inth/integrations@1.0.0

### Inth consent SDK 1.0

First stable release of `@inth/sdk`, `@inth/react`, `@inth/nextjs`, `@inth/tanstack-start`, `@inth/vue`, `@inth/nuxt`, `@inth/svelte`, `@inth/astro`, `@inth/angular`, `@inth/integrations`, and `@inth/node` on the `latest` npm dist-tag.

- **Web SDKs and script tag:** shared consent engine, folding `ConsentBanner`, `PrivacyChoicesLink`, server-resolved first paint, inline manifest wording, IAB TCF 2.4, GPP, and policy-controlled surface appearance (including `appearance.footer`).
- **Integrations and `remoteScripts`:** 70+ consent-gated vendor loaders with Google Consent Mode v2, early inline start for returning visitors, and deferred engine loading.
- **Storage and WebMCP:** single steady-state `inth` cookie and `localStorage` entry (with lazy upgrade from v3 records) and built-in WebMCP consent tools (`webMCP: false` to disable).
- **Server client (`@inth/node`):** consent checks, user linking, and identity tokens for Node.js 20.3+, Vercel Functions, and Cloudflare Workers.

## @inth/integrations@0.0.0-alpha.0 (alpha)

### First alpha of the Inth consent SDK

`@inth/sdk` and the framework packages publish as `0.0.0-alpha.0` under the `alpha` dist-tag: `@inth/react`, `@inth/nextjs`, `@inth/tanstack-start`, `@inth/vue`, `@inth/nuxt`, `@inth/svelte`, `@inth/astro`, `@inth/angular` and `@inth/integrations`. Install the package for your framework with the tag, such as `npm install @inth/react@alpha`.

## @c15t/integrations@3.2.0-canary.0 (canary)

### Add Attentive integration

`attentiveTag` from `@c15t/integrations/attentive` loads the Attentive tag after `marketing` consent. Attentive cannot be stopped once it runs, so withdrawing consent reloads the page.

### Add Lucky Orange

`luckyOrange` from `@c15t/integrations/lucky-orange` loads Lucky Orange after
`measurement` consent and sets its privacy consent status. Turn on Require
Consent in the Lucky Orange dashboard, and keep the default page reload when
consent is withdrawn. The CLI can generate the integration too.

### Allowed scripts start from the server HTML

Next.js, TanStack Start, Nuxt and SvelteKit now start the `scripts` entries a
visitor's consent already allows from the server-rendered HTML, before the page
hydrates. An inline script runs after first paint and inserts their tags; the
script loader adopts them. On a throttled mobile profile, vendors started about
800 ms sooner. This covers React 18 and 19, and every vendor helper in
`@c15t/integrations` except Cloudflare Zaraz and Sentry.

Nothing starts while the policy asks the visitor to choose, or from prerendered
or cached HTML. Set `scriptLoader: { serverStart: false }` to start every entry
after hydration, as before.

### Add RB2B

`rb2b` from `@c15t/integrations/rb2b` loads RB2B after `marketing` consent.
RB2B has no stop API, so keep the default page reload when consent is
withdrawn. The CLI can generate the integration too.

### Add Wisepops consent integration

`wisepops()` from `@c15t/integrations/wisepops` loads Wisepops after `marketing` consent. Wisepops can't revoke consent from code, so c15t reloads the page on revocation. The CLI can add it during setup.

### Add AdRoll consent integration

Load AdRoll after `marketing` consent with `adrollPixel` from `@c15t/integrations/adroll`. AdRoll has no API to stop it, so keep the default page reload when consent is withdrawn. The CLI can now add it during setup.

### Add Adobe Target consent integration

`adobeTarget()` from `@c15t/integrations/adobe-target` loads Adobe Target after `experience` consent, using either a self-hosted at.js file or Adobe Experience Platform Web SDK 2.21 or later. On revocation it denies Target through Adobe's consent APIs; keep the page reload on to stop code that already ran. The CLI can add it during setup.

### Add Pendo

`pendo` from `@c15t/integrations/pendo` loads Pendo after `measurement`
consent. When consent is withdrawn it stops Pendo's event sending, and resumes
it with the same visitor if consent returns. The CLI can generate the
integration too.

### Add Statable analytics

`statableAnalytics` from `@c15t/integrations/statable-analytics` loads
Statable after `measurement` consent. Statable has no stop API, so keep the
default page reload when consent is withdrawn. The CLI can generate the
integration too.

### Add Insider One integration

`insiderTag` from `@c15t/integrations/insider` loads the Insider One tag after `marketing` consent, with optional user attributes, currency and page context. Withdrawing consent sends `gdpr_optin: false` to Insider and reloads the page.

### Add Zendesk Messaging consent integration

`zendeskWidget()` from `@c15t/integrations/zendesk` loads Zendesk Messaging only after `functionality` consent. It sets Zendesk's cookie range to `all` with measurement consent and `functional` without it. On revocation it sends `none`, which hides the widget and clears its storage. The CLI can add it during setup. See [Other chat and support tools](https://c15t.com/docs/integrations/other-chat-and-support#zendesk-messaging).

### Add Dynamic Yield consent integration

`dynamicYield()` from `@c15t/integrations/dynamic-yield` loads Dynamic Yield after `experience` consent and sends the choice through Dynamic Yield's Active Cookie Consent API. The CLI can add it during setup.

### Add Salesforce Account Engagement integration

`pardotTracking` from `@c15t/integrations/salesforce-pardot` loads Salesforce Account Engagement (Pardot) after `marketing` consent. In the default consent mode, withdrawing consent calls Pardot's `revokeConsent` and reloads the page.

### Add Gorgias Chat consent integration

`gorgiasChat()` from `@c15t/integrations/gorgias` loads Gorgias Chat only after `functionality` consent. Without `measurement` consent it turns off the widget's Segment analytics. Gorgias has no shutdown API, so revocation relies on c15t's page reload. The CLI can add it during setup. See [Other chat and support tools](https://c15t.com/docs/integrations/other-chat-and-support#gorgias-chat).

### Rewrite npm descriptions for search

npm search scores a phrase in the description far above the same words in
keywords or the README. Each package description now names the phrases
people search for that package: "cookie banner", "cookie consent manager",
"consent management platform" and "Google Consent Mode v2" on `c15t`,
"React cookie banner" on `@c15t/react`, "Vue cookie consent" on `@c15t/vue`,
and so on. `c15t` keeps "The open standard for cookie banners". Supporting
packages describe their role in c15t instead of repeating the main
package's phrases. Keyword lists are shorter. No code changes.

### Add The Trade Desk consent integration

Load The Trade Desk Universal Pixel after `marketing` consent with `theTradeDeskPixel` from `@c15t/integrations/the-trade-desk`. The Trade Desk has no API to stop its SDK, so keep the default page reload when consent is withdrawn. The CLI can now add it during setup.

### Send c15t consent to Shopify

`@c15t/integrations/shopify` adds `createShopifyCustomerPrivacy`, a bridge that
sends each c15t choice to Shopify's Customer Privacy API. Pass its `setup` to
Hydrogen's `ShopifyScripts` with `consent: { mode: 'custom-banner' }`, and
Hydrogen holds analytics events until the visitor has answered the c15t
banner. Under an opt-out policy, Shopify applies its region defaults until the
visitor saves a choice. See the
[Shopify guide](https://c15t.com/docs/integrations/shopify).

### Add Marketo Munchkin integration

`marketoMunchkin` from `@c15t/integrations/marketo` loads Adobe Marketo Munchkin after `marketing` consent. Munchkin has no API to stop tracking, so withdrawing consent reloads the page.

### Add LiveIntent consent integration

Load LiveIntent's LiveConnect tag after `marketing` consent with `liveIntentTag` from `@c15t/integrations/liveintent`. LiveConnect has no API to stop it, so keep the default page reload when consent is withdrawn. The CLI can now add it during setup.

### Add Appcues consent integration

`appcues()` from `@c15t/integrations/appcues` loads Appcues after `experience` consent. Use `onReady` to identify the visitor once the SDK loads. On revocation it calls `Appcues.reset()` and c15t reloads the page. The CLI can add it during setup.

### Add Ada consent integration

`ada()` from `@c15t/integrations/ada` imports the Ada Messaging Web SDK only after `functionality` consent. On revocation it calls Ada's `stop()`, which removes the widget but keeps stored conversations. The CLI can add it during setup. See [Other chat and support tools](https://c15t.com/docs/integrations/other-chat-and-support#ada).

### Add Clay consent integration

Load Clay after marketing consent with the `clay` helper, with vendor metadata, framework registration examples and CLI setup.

### Add Customer.io integration

`customerIo` from `@c15t/integrations/customer-io` loads Customer.io Data Pipelines after `marketing` consent. Withdrawing consent clears the stored identity with `reset()` and reloads the page, because `reset()` does not stop the SDK from sending.

### Add Optimizely Web Experimentation consent integration

`optimizelyWeb()` from `@c15t/integrations/optimizely` loads Optimizely Web Experimentation after `experience` consent. On revocation, c15t removes the snippet and reloads the page. The CLI can add it during setup.

### Add Vector

`vector` from `@c15t/integrations/vector` loads Vector after `marketing`
consent. Vector has no stop API, so keep the default page reload when consent
is withdrawn. The CLI can generate the integration too.

## @c15t/integrations@3.1.0

### PostHog no longer starts after a refusal that lands mid-download

With `posthog({ loadMode: 'after-consent' })`, a refusal that arrived while
`array.js` was still downloading did not stop PostHog. When the download
finished, PostHog started, sent a `$pageview` and a `/flags` request, and with
`cookieless_mode: 'never'` wrote its cookie and storage.

A refusal now clears PostHog's queued init, so `array.js` starts nothing. If the
visitor allows measurement again on the same page after `array.js` has run,
PostHog starts on the next page load.

### List Sentry in the preference dialog when the app runs the Sentry SDK

`sentry({ getClient })` declared the `sentry` vendor without a name or privacy
policy URL. Core logged a missing-declaration warning, and a site that shows
vendor switches could not list Sentry, so visitors could not turn it off inside
a granted category. The script now carries the same vendor details as
`sentry({ dsn })`.

### Get the provider's event dispatcher in every framework

Each framework now hands you one event dispatcher that sends to the provider's
registered scripts and reads consent when an event goes out:

- `useEventDispatcher()` from `c15t/react`, `c15t/next` and
  `c15t/tanstack-start`
- `useEventDispatcher()` from `c15t/vue/vue-plugin`, auto-imported in Nuxt
- `getEventDispatcher()` from `@c15t/svelte`
- `getEventDispatcher()` from `c15t/astro/client`
- `getEventDispatcher(runtime)` from `@c15t/browser`

All dispatchers for one provider share a pageview history, so a consent change
or a remount no longer drops or resends a pageview, and an event sent right
after a visitor withdraws consent is dropped. Pass `scripts` to add more
destinations and `pageviews` to choose which integrations get single-page-app
pageviews. `createEventDispatcher` from `@c15t/integrations/events` still works
for code without a provider.

### Clearer npm descriptions and keywords

Each package's npm description now says what it does in the words people
search for, such as cookie consent, cookie banner, GDPR, Google Consent Mode v2
and IAB TCF. Keywords add common search terms while preserving existing
framework, brand and integration terms. The schema and UI packages now link
to their directories in the repository. Framework, browser and core READMEs
now explain how consent policies handle GDPR and other privacy laws before
the setup instructions.

## @c15t/integrations@3.0.0

### c15t v3

c15t v3 is stable and published under the `latest` tag. See the
[3.0.0 changelog](https://c15t.com/changelog/3.0.0) for new features, breaking
changes and upgrade guides.

## @c15t/integrations@3.0.0-alpha.11 (alpha)

### Add a Vercel Speed Insights integration

`vercelSpeedInsights()` from `@c15t/integrations/vercel-speed-insights` loads
Vercel's Web Vitals collector once measurement is allowed. The collector keeps
running after its script is removed, so on revocation the helper also drops
every report through Speed Insights' `beforeSend` hook. Pass your own
`beforeSend` to edit reports while measurement is allowed. Remove
`<SpeedInsights />` or `injectSpeedInsights()` from `@vercel/speed-insights`
when you switch. The CLI offers Vercel Speed Insights in its integration picker.

## @c15t/integrations@3.0.0-alpha.10 (alpha)

### Log and skip a helper with a missing vendor ID instead of throwing

Helpers that need an account ID, such as `posthog()`, `googleTagManager()` and
`metaPixel()`, threw when the ID was empty or only whitespace. IDs usually come
from environment variables, so a blank `VITE_POSTHOG_KEY=` threw while the app
rendered and took the consent banner down with it.

These helpers now log an error such as
`posthog: missing or invalid id. The script will not load.` with
`console.error` and return a script that never loads. The rest of the page,
including the consent UI, keeps working, and the vendor stays listed in the
preference center. An ID in the wrong format, such as a
malformed Mixpanel token, LogRocket app ID or Klaviyo public key, is handled the
same way, with the existing message.

Other configuration mistakes, such as a non-https `scriptUrl` override or an
invalid RudderStack consent mapping, still throw. `@c15t/scripts` re-exports
these helpers and behaves the same way.

### Load the Google tag and Google Tag Manager only after consent

`gtag()` and `googleTagManager()` take a `loadMode` option, with the same
values as `posthog()`. The default, `'always'`, keeps today's behavior: the
script loads before a choice and sends Google Consent Mode signals.

With `loadMode: 'after-consent'`, the helper sends no request to Google and
creates no `dataLayer` until its category is allowed. The script then loads
once. The `consent` `default` command still comes first, with the visitor's
current choices, and later changes send `update`. Visitors whose category is
denied send Google nothing, so Consent Mode cannot model their conversions.

The helper waits for the category to be allowed, not for a recorded choice.
Under an `opt-in` policy, that means after the visitor allows it. Under an
`opt-out` or `none` policy, optional categories are allowed before a choice,
so the script loads on the first page.

`gtag()` waits for its `category`. `googleTagManager()` gains a `category`
option. With `'after-consent'` it defaults to
`{ or: ['measurement', 'marketing'] }`, so the container loads once the
visitor allows either; pass `'measurement'` for a container with only
Analytics tags. With `'always'` the default stays `'necessary'`.

```ts
gtag({ id: 'G-XXXXXXXXXX', category: 'measurement', loadMode: 'after-consent' });
googleTagManager({ id: 'GTM-XXXXXXX', loadMode: 'after-consent' });
```

## @c15t/integrations@3.0.0-alpha.8 (alpha)

### List integration vendors in the preference dialog

`@c15t/integrations` helpers now set `vendorDetails` (name and privacy policy)
on their scripts, so the dialog gives each vendor its own switch without a
`vendors` declaration. A vendor declared in `vendors` or by the backend still
replaces these details.

## @c15t/integrations@3.0.0-alpha.6 (alpha)

### Add a Sentry integration

Add `sentry()` from `@c15t/integrations/sentry`, with CDN and app-managed SDK modes,
CLI setup and the `@c15t/scripts/sentry` compatibility export. Errors run before
consent by default; Replay and SDK data collection wait for measurement.
`loadMode: 'after-consent'` gates errors too.

Apply consent at initialization and before sending data. Withdrawal stops Replay
without flushing pending recordings. Shared configurations coordinate consent and
reuse the SDK bundle and recorder across renders.

Add core `Script.observeConsentBeforeLoad` and `Script.resourceKey`. Shared
resources retain each registration's callbacks, consent and ownership, including
registrations that join after loading completes.

### Stop the first vendor helper call from loading the ICU collator

Integration helpers such as `googleTagManager()` and `metaPixel()` built their
manifest cache key by sorting config keys with `localeCompare`. The first
`localeCompare` call in a page makes the browser set up its collator, so a page
that had not compared strings yet paid for it on the first helper call. The
cache key now sorts keys with a plain comparison.

The preference draft's vendor list sort had the same problem. It now uses
`compareCanonical` like the rest of core, so mounting a preference center no
longer loads the collator either.

In headless Chromium with 4x CPU throttling, a page that calls the GTM, GA4 and
Meta Pixel helpers spends about 30 ms less on the main thread during load.

## @c15t/integrations@3.0.0-alpha.4 (alpha)

### Turn off PostHog modules you do not use

`posthog()` from `@c15t/integrations/posthog` takes a `features` option with `surveys`, `heatmaps`, `deadClicks`, `webVitals` and `featureFlags` switches. Set one to `false` and PostHog skips that feature's module or its `/flags` requests. `surveys: false` is the only way to skip `surveys.js`, which PostHog downloads even when surveys are off in the project. Unset switches keep today's behavior, and `initOptions` still wins over a switch for the same key.

## @c15t/integrations@3.0.0-alpha.3 (alpha)

### Add a Klaviyo integration

`klaviyo()` from `@c15t/integrations/klaviyo` loads Klaviyo.js, which serves both signup forms and onsite tracking, only once marketing and measurement are both allowed. Pass `category` to use a different consent condition. `mode: 'forms-only'` loads on marketing alone and sets Klaviyo's `__kla_off` cookie before the bundle runs, so forms render while Klaviyo's web tracking stays off. The helper installs Klaviyo's queued `klaviyo` object and sends no `identify` or `track` calls of its own. Unlike Klaviyo's snippet, awaiting, serializing or stringifying that object before Klaviyo.js loads queues nothing, so it cannot stall the calls queued after it.

Registry entries can now declare a compound consent condition in `consentCategory`, such as `{ and: ['marketing', 'measurement'] }`, and there is a new `email-and-sms` integration category. Code that reads `consentCategory` as a string must handle the object form. The CLI offers Klaviyo in its integration picker.

### Ship a c15t skill and the v3 guides in every package

Each package now ships a `SKILL.md` next to `AGENTS.md`, telling coding agents
how to pick a setup, which rules to follow and how to verify consent, with
links into the bundled Markdown. `@c15t/core`, `@c15t/react`, `@c15t/nextjs`,
`@c15t/scripts`, `@c15t/browser`, `@c15t/integrations` and `@c15t/cli` publish
it for the first time.

The bundled docs follow the rewritten v3 guides: concept pages, a setup
chooser, a full page set for every framework, and a new HTML guide for the
script tag in `@c15t/browser`. `@c15t/iab` points its homepage and README at
the new IAB page.

### Fix consent handling, IDs and loader URLs in vendor helpers

Amplitude now queues `setOptOut(false)` when it loads with measurement consent, so an opt-out Amplitude saved in its cookie after an earlier revocation no longer keeps tracking off. The Amplitude script now stays on the page after revocation (`persistAfterConsentRevoked: true`) and a later grant calls `setOptOut(false)` on the running SDK instead of loading the bundle a second time.

Heap keeps the methods of a running heap.js when measurement consent is granted again without a page reload, instead of replacing them with queue stubs.

Matomo with `defaultConsent: 'given'` queues `setConsentGiven` and the initial page view only when the visitor has measurement consent as the script loads, and queues `requireConsent` otherwise. Vendor helpers now run their consent-granted and consent-denied steps only when that vendor's consent changes, so a change to an unrelated category no longer queues another Matomo page view.

Umami receives an array of `domains` as the comma-separated `data-domains` list its tracker reads, instead of a JSON array.

`xPixelEvent`, `metaPixelEvent`, `metaPixelCustomEvent`, `metaPixelSingleEvent` and `metaPixelSingleCustomEvent` now do nothing when the pixel global is missing, like the other event helpers. `xPixelEvent` no longer throws before marketing consent.

The TikTok Pixel records the pixel in `ttq._i`, `ttq._t` and `ttq._o` the way `ttq.load()` does in TikTok's base code, and grants TikTok consent once instead of twice.

Helpers with a required ID now throw `<helper>: missing or invalid <option>` when the ID is empty or only whitespace: `metaPixel`, `tiktokPixel`, `snapchatPixel`, `pinterestTag`, `redditPixel`, `xPixel`, `linkedinInsights`, `microsoftUet`, `openaiPixel`, `googleTagManager`, `gtag`, `posthog`, `databuddy`, `fathomAnalytics`, `crisp` and `intercom`. These IDs are also trimmed. An empty or whitespace-only `scriptUrl` or `scriptSrc` now counts as unset and uses the vendor's default loader.

Crisp keeps a `window.$crisp` queue the page filled before the helper ran.

`cloudflareZaraz` now sets `vendor: 'cloudflare-zaraz'`, so visitors can turn it off like other vendors. While it is off, every Zaraz purpose mapped to an optional category is denied.

### Rename the vendor integrations package

Replace `@c15t/scripts` with `@c15t/integrations` in v3 dependencies and imports.
Vendor subpaths, helper names, and the `scripts` configuration option stay the
same. `@c15t/scripts` remains available as a deprecated compatibility package
throughout v3, re-exporting the same implementation and types. Compatibility
ends in v4; previously published versions remain available on npm.

The CLI installs and imports `@c15t/integrations` in generated applications.
Run `c15t codemods scripts-to-integrations --dry-run --json` to preview import
changes in JavaScript and TypeScript files, then repeat without `--dry-run` to
apply them. Update package dependencies and Vue or Svelte component imports
separately.
