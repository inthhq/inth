## @inth/angular@1.0.9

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

## @inth/angular@1.0.8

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

## @inth/angular@1.0.7

### Join the web SDK release group

Use standalone components and signals in Angular 20, 21 or 22. Run `ng add @inth/angular` to register the provider and add a banner.

## @inth/angular@1.0.0

### Inth consent SDK 1.0

First stable release of `@inth/sdk`, `@inth/react`, `@inth/nextjs`, `@inth/tanstack-start`, `@inth/vue`, `@inth/nuxt`, `@inth/svelte`, `@inth/astro`, `@inth/angular`, `@inth/integrations`, and `@inth/node` on the `latest` npm dist-tag.

- **Web SDKs and script tag:** shared consent engine, folding `ConsentBanner`, `PrivacyChoicesLink`, server-resolved first paint, inline manifest wording, IAB TCF 2.4, GPP, and policy-controlled surface appearance (including `appearance.footer`).
- **Integrations and `remoteScripts`:** 70+ consent-gated vendor loaders with Google Consent Mode v2, early inline start for returning visitors, and deferred engine loading.
- **Storage and WebMCP:** single steady-state `inth` cookie and `localStorage` entry (with lazy upgrade from v3 records) and built-in WebMCP consent tools (`webMCP: false` to disable).
- **Server client (`@inth/node`):** consent checks, user linking, and identity tokens for Node.js 20.3+, Vercel Functions, and Cloudflare Workers.

## @inth/angular@0.0.0-alpha.0 (alpha)

### First alpha of the Inth consent SDK

`@inth/sdk` and the framework packages publish as `0.0.0-alpha.0` under the `alpha` dist-tag: `@inth/react`, `@inth/nextjs`, `@inth/tanstack-start`, `@inth/vue`, `@inth/nuxt`, `@inth/svelte`, `@inth/astro`, `@inth/angular` and `@inth/integrations`. Install the package for your framework with the tag, such as `npm install @inth/react@alpha`.
