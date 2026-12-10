---
title: RudderStack
description: Gate RudderStack on web consent or sync mobile opt-out and
  destination consent maps with Inth in Swift, Kotlin, React Native, and Expo.
seoTitle: RudderStack consent for web and mobile with Inth
seoDescription: Load RudderStack Analytics after web consent or sync mobile
  putOptOut and destination consent maps with Inth in Swift, Android, React
  Native, and Expo.
icon: rudderstack
group: integrations
---

Gate RudderStack JavaScript SDK on [web consent](#web), or sync RudderStack mobile opt-out and destination consent maps in [Swift, Kotlin, React Native, and Expo apps](#mobile).

## Web

By default, `rudderstack` keeps the RudderStack JavaScript SDK off the page until `analytics` is granted and sends no consent signal. With `consentManagement`, it loads the SDK immediately in RudderStack's buffered, cookieless pre-consent mode and calls `rudderanalytics.consent()` with allowed and denied consent IDs mapped from Inth categories.

### Configure RudderStack

Copy the source write key and HTTPS data plane URL from your RudderStack source. Never expose control-plane credentials in the browser.

| Package manager | Command                          |
| :-------------- | :------------------------------- |
| npm             | `npm install @inth/integrations` |
| pnpm            | `pnpm add @inth/integrations`    |
| yarn            | `yarn add @inth/integrations`    |
| bun             | `bun add @inth/integrations`     |

```ts title="src/consent-scripts.ts"
import { rudderstack } from '@inth/integrations/rudderstack';

export const scripts = [
	rudderstack({
		writeKey: 'YOUR_SOURCE_WRITE_KEY',
		dataPlaneUrl: 'https://your-data-plane.example.com',
	}),
];
```

Complete your [framework quickstart](https://inth.com/docs/sdk/frameworks) first, and remove the vendor's original snippet, SDK initializer, or tag manager entry so the vendor loads only through Inth.

The vendor guides put helpers in `src/consent-scripts.ts`. If your quickstart already defines a `scripts` array, add the helper to that array instead. Pass `scripts` to your existing Inth provider below rather than mounting a second provider.

**Next.js**

Add `scripts` to `inth.config.ts`, next to `next.config.ts`:

```ts title="inth.config.ts"
import { defineConsentConfig } from '@inth/nextjs';
import { scripts } from './src/consent-scripts';

export default defineConsentConfig({ scripts });
```

Keep your existing options, such as `mode` and `routePrefix`, in the same call. `InthProvider` reads this file in the browser for App Router, Pages Router, and static export, so your layout keeps passing only `state`. See [Next.js scripts and embeds](https://inth.com/docs/sdk/next/scripts).

**TanStack Start**

Import `scripts` in your root route and pass them as a top-level prop on your existing `InthProvider`. Keep the loader from the [TanStack Start quickstart](https://inth.com/docs/sdk/tanstack-start/quickstart):

```tsx title="src/routes/__root.tsx"
import { scripts } from '../consent-scripts';

<InthProvider state={consent} scripts={scripts}>
```

Import vendor helpers in the root route module, not in a server function, because script configurations carry callbacks that cannot be serialized. See [TanStack Start scripts](https://inth.com/docs/sdk/tanstack-start/scripts).

**React**

Pass `scripts` alongside `mode` in your existing `InthProvider` options:

```tsx title="src/consent.tsx"
import { scripts } from './consent-scripts';

<InthProvider options={{ mode, scripts }}>
```

`mode` is the `manifest()` value from the [React quickstart](https://inth.com/docs/sdk/react/quickstart). Keep your banner, dialog, and preferences link inside the provider. See [React scripts and embeds](https://inth.com/docs/sdk/react/scripts).

**Nuxt**

Register `scripts` under `inth` in `app/app.config.ts`. Adjust the import path to match where you created `consent-scripts.ts`:

```ts title="app/app.config.ts"
import { scripts } from '../src/consent-scripts';

export default defineAppConfig({
  inth: { scripts },
});
```

The Nuxt module merges this over `nuxt.config.ts` and starts one script loader in the browser after hydration. Keep `scripts` out of `nuxt.config.ts`, which serializes to JSON and strips vendor callbacks. See [Nuxt scripts and embeds](https://inth.com/docs/sdk/nuxt/scripts).

**Vue**

Pass `scripts` to your existing `inth` plugin registration in `src/main.ts`:

```ts title="src/main.ts"
import { inth, manifest } from '@inth/vue/vue-plugin';
import { scripts } from './consent-scripts';

app.use(inth, {
  mode: manifest(),
  scripts,
});
```

Keep your existing `mode` and other options. The plugin owns the script loader, so do not call `createScriptLoader` from a component. See [Vue scripts and embeds](https://inth.com/docs/sdk/vue/scripts).

**Astro**

Export `scripts` from the client entrypoint `src/inth.client.ts` created in the [Astro quickstart](https://inth.com/docs/sdk/astro/quickstart). If it already exports scripts, merge the arrays. Leave `astro.config.mjs` unchanged.

```ts title="src/inth.client.ts"
import type { InthClientOptionsExtension } from '@inth/astro';
import { scripts } from './consent-scripts';

export default { scripts } satisfies InthClientOptionsExtension;
```

Do not place vendor helpers in `astro.config.mjs`, which serializes options into the page and drops callbacks. The integration attaches this client entrypoint to the shared runtime across pages and `ClientRouter` navigation.

**Svelte**

Import `scripts` in the component that renders your existing provider and pass them as a top-level prop:

```svelte title="src/App.svelte"
<script lang="ts">
  import { InthProvider, manifest } from '@inth/svelte';
  import { scripts } from './consent-scripts';
</script>

<InthProvider mode={manifest()} {scripts}>
  <!-- Keep your application, consent UI and preferences link here. -->
</InthProvider>
```

Keep the styles and consent UI from the [Svelte quickstart](https://inth.com/docs/sdk/svelte/quickstart). The provider owns and disposes the script loader.

**SvelteKit**

Pass `scripts` to your existing `InthProvider` in the root layout. Keep the handle and layout load from the [SvelteKit quickstart](https://inth.com/docs/sdk/sveltekit/quickstart):

```svelte title="src/routes/+layout.svelte"
<script lang="ts">
  import { InthProvider } from '@inth/svelte/kit';
  import { scripts } from '../consent-scripts';

  let { children, data } = $props();
</script>

<InthProvider state={data.consent} {scripts}>
  {@render children()}
  <!-- Keep your consent UI and preferences link here. -->
</InthProvider>
```

Import vendor helpers in the layout component, not in `+layout.server.ts`, because server load functions cannot return callbacks. Prerendered, static, and SPA pages use the same `scripts` prop. If you pass an external `runtime`, register `scripts` when creating that runtime instead.

**Solid**

Pass `scripts` in your existing `InthProvider` options:

```tsx title="src/consent.tsx"
import { scripts } from './consent-scripts';

<InthProvider options={{ projectUrl, scripts }}>
```

`projectUrl` is the value from the [Solid quickstart](https://inth.com/docs/sdk/solid/quickstart). Keep your banner and preferences link inside the provider. See [Solid scripts](https://inth.com/docs/sdk/solid/scripts).

**Angular**

Pass `scripts` to your existing `provideInth()` call in `src/app/app.config.ts`, next to `mode`:

```ts title="src/app/app.config.ts"
import { provideZonelessChangeDetection } from '@angular/core';
import type { ApplicationConfig } from '@angular/core';
import { hosted, provideInth } from '@inth/angular';

import { scripts } from '../consent-scripts';

export const appConfig: ApplicationConfig = {
	providers: [
		provideZonelessChangeDetection(),
		provideInth({
			// Keep the mode and other options from your quickstart.
			mode: hosted(),
			projectUrl: 'https://your-project.inth.app',
			scripts,
		}),
	],
};
```

Keep your mode, styles, and consent UI from the [Angular quickstart](https://inth.com/docs/sdk/angular/quickstart). Keep `provideInth()` in `app.config.ts`, which the server config merges, rather than in a server-only file. See [Angular scripts](https://inth.com/docs/sdk/angular/scripts).

**HTML**

`@inth/integrations` helpers are ES modules that require a bundler. On a plain HTML page using the Inth script tag, paste the vendor's snippet inside an inert `<script type="text/plain">` element:

```html
<script type="text/plain" data-inth-category="analytics">
  // The vendor's snippet, unchanged
</script>
```

Use the category listed for the vendor on this page. Inth runs the snippet once that category is allowed and reloads the page on withdrawal. Helper options such as `loadMode` do not apply to pasted snippets. See [HTML scripts](https://inth.com/docs/sdk/html/scripts).

**JavaScript**

Pass `scripts` to `init()` from `@inth/sdk`, alongside `mode`:

```ts
import { init, manifest } from '@inth/sdk';
import { scripts } from './consent-scripts';

const consent = init({
  mode: manifest(),
  scripts,
});
```

With `createConsentRuntime` from `@inth/sdk/runtime`, pass `scripts` there instead. If you construct a kernel manually, attach one loader from `@inth/sdk/modules/script-loader`. See [JavaScript scripts](https://inth.com/docs/sdk/javascript/scripts).

### Options

| Option              | Default                                           | Behavior                                                                                                                                                                                                                                |
| ------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `writeKey`          | Required                                          | Source write key, trimmed. Blank values log an error and skip loading.                                                                                                                                                                  |
| `dataPlaneUrl`      | Required unless `dataPlaneHost` is set            | HTTPS data plane URL. Missing, invalid, or non-HTTPS URLs log an error and skip loading. Wins over `dataPlaneHost`.                                                                                                                     |
| `dataPlaneHost`     | None                                              | Data plane hostname, such as `example.dataplane.rudderstack.com`, with no scheme, port or path. Events go to `https://<dataPlaneHost>`. A remote integration uses this. Anything other than a hostname logs an error and skips loading. |
| `consentManagement` | None                                              | `{ mapping }` from Inth categories to RudderStack consent IDs. Switches to destination consent mode.                                                                                                                                    |
| `loadOptions`       | `{}`                                              | Third argument to `rudderanalytics.load()`. Must be JSON-serializable.                                                                                                                                                                  |
| `trackPageView`     | `true`                                            | Queues `rudderanalytics.page()` before the loader.                                                                                                                                                                                      |
| `scriptUrl`         | `https://cdn.rudderlabs.com/v3/modern/rsa.min.js` | Loader URL override. Non-HTTPS URLs throw; blank values use the default.                                                                                                                                                                |

### Loading and revocation

`rudderstack` uses the `analytics` category, and `consentManagement` selects the mode:

| Mode                | When it loads                                               | On consent change                                 | On revocation                                               |
| ------------------- | ----------------------------------------------------------- | ------------------------------------------------- | ----------------------------------------------------------- |
| Default             | After `analytics` is granted, with `load` and `page` queued | Nothing                                           | Removes the script element and calls no RudderStack API     |
| `consentManagement` | On every page in pre-consent state                          | Calls `rudderanalytics.consent()` with mapped IDs | Keeps the SDK and calls `consent()` with revoked IDs denied |

### Map destination consent

`consentManagement` loads the SDK before the visitor chooses. Use it only when every destination in your workspace carries a consent ID from your mapping, because Inth cannot inspect workspace destination settings from the browser:

```ts
rudderstack({
	writeKey: 'YOUR_SOURCE_WRITE_KEY',
	dataPlaneUrl: 'https://your-data-plane.example.com',
	consentManagement: {
		mapping: {
			analytics: ['YOUR_ANALYTICS_CONSENT_ID'],
			marketing: ['YOUR_ADVERTISING_CONSENT_ID'],
		},
	},
});
```

The helper configures `preConsent.enabled`, buffered event delivery, and `consentManagement.provider: 'custom'` in `loadOptions`. Storage defaults to `{ strategy: 'none' }` unless overridden by `preConsent.storage` in `loadOptions`. Before `load`, it queues `consent()` placing allowed category IDs in `allowedConsentIds` and denied IDs in `deniedConsentIds`. Turning off the `rudderstack` vendor denies every mapped ID. An empty mapping or a category with no non-blank IDs throws.

### Verify RudderStack

In default mode, allowing `analytics` loads `rsa.min.js` with `data-rsa-write-key` and sends a page event to your data plane URL.

Test in a private window with an opt-in policy. Open DevTools Network, disable the cache, and filter by the vendor's domain:

1. Load the page. No request goes to the vendor before you make a choice.
2. Click Reject, then reload. Still no request goes to the vendor.
3. Open Privacy settings and allow the helper's category. The vendor script loads without a page reload.
4. Turn the category off again and save. Inth reloads the page, and the reloaded page makes no vendor request.

Inth reloads on revocation because removing a `<script>` element does not stop code that already ran. Listeners, timers, and queued events stay active until the page unloads. If you set `reloadOnConsentRevoked: false`, stop the vendor yourself by registering a callback-only script whose `onConsentChange` calls the vendor's opt-out API, as shown in [custom integrations](https://inth.com/docs/sdk/integrations/building-integrations), and checking permission before your own event calls.

Reloading does not delete cookies the vendor already wrote. Configure cookie cleanup with [clear on revocation for your framework](./overview.md#vendor-switches-and-cookie-cleanup).

The helper lists its vendor in the preference dialog so visitors can switch it off inside an allowed category. See [vendor consent for your framework](./overview.md#vendor-switches-and-cookie-cleanup). For navigation and expiry checks, see [consent verification](https://inth.com/docs/sdk/guides/verify-consent).

In `consentManagement` mode, verify destinations in a private window with an opt-in policy:

1. Load the page. `rsa.min.js` loads before a choice, and destinations mapped to denied categories receive no events.
2. Open Privacy settings and allow `analytics`. Without a reload, `analytics` destinations start receiving events while `marketing`-only destinations still receive none.
3. Turn `analytics` off and save. Inth reloads the page, and `analytics` destinations receive no events on the new page.

See [consent verification](https://inth.com/docs/sdk/guides/verify-consent) for navigation and hosting checks.

## Mobile

The bundled RudderStack helper in `InthApple`, `inth-android`, `@inth/react-native/integrations`, and `@inth/nitro-ui/integrations` drives RudderStack's `optOut` (`putOptOut`) API and an optional destination consent map (`categories`, `allowedConsentIds`, and `deniedConsentIds`). Your app installs RudderStack separately.

* **Single-category opt-out mode.** Omit `categoryMapping` to gate `putOptOut` on one category, `analytics` by default. Pending, denied, and detached states opt out (`true`); a grant opts in (`false`).
* **Destination consent mode.** Pass `categoryMapping` and `setConsent` to map each optional Inth category to RudderStack consent IDs. On grant, `setConsent` runs before `putOptOut(false)`. When every mapped ID is denied, `putOptOut(true)` runs before `setConsent` with all IDs denied.

### Before you start

Complete the [Swift](../frameworks/swift/quickstart.md), [Android](https://inth.com/docs/sdk/android/quickstart), or [React Native](https://inth.com/docs/sdk/react-native/quickstart) quickstart and add your gated categories to your Inth policy and native configuration. Initialize the RudderStack mobile SDK opted out so nothing sends before this helper connects.

### Connect a Swift app

```swift title="RudderStackConsentOwner.swift"
import InthApple
import InthCore
import Rudder

final class RudderStackConsentOwner {
    private let integration: RudderStackIntegration

    init(
        core: ConsentCore,
        client: RSClient,
        updateConsentFilter: @escaping @Sendable (RudderStackConsent) -> Void
    ) {
        integration = RudderStackIntegration(
            core: core,
            categoryMapping: [
                .analytics: ["YOUR_ANALYTICS_CONSENT_ID"],
                .marketing: ["YOUR_ADVERTISING_CONSENT_ID"],
            ],
            putOptOut: { client.optOut($0) },
            setConsent: updateConsentFilter
        )
    }

    func stop() { integration.cancel() }
    func syncAfterReset() { integration.sync() }
}
```

### Connect an Android app

```kotlin title="RudderStackConsent.kt"
import com.inth.android.integrations.RudderStackConsent
import com.inth.android.integrations.RudderStackIntegration
import com.inth.core.Inth
import com.inth.core.model.ConsentCategory
import com.rudderstack.android.sdk.core.RudderClient

fun connectRudderStackConsent(
	client: RudderClient,
	updateConsentFilter: (RudderStackConsent) -> Unit,
	onError: (Exception) -> Unit,
): RudderStackIntegration {
	val core = checkNotNull(Inth.current) { "Install Inth before connecting RudderStack" }
	return RudderStackIntegration(
		core = core,
		categoryMapping = mapOf(
			ConsentCategory.ANALYTICS to listOf("YOUR_ANALYTICS_CONSENT_ID"),
			ConsentCategory.MARKETING to listOf("YOUR_ADVERTISING_CONSENT_ID"),
		),
		putOptOut = { client.optOut(it) },
		setConsent = updateConsentFilter,
		onError = onError,
	)
}
```

### Connect React Native or Expo

Copy the connection function into `rudderstack-consent.ts`:

```ts title="rudderstack-consent.ts"
import { connectRudderStack } from '@inth/react-native/integrations';
import type {
	ConsentIntegration,
	RudderStackCategoryMapping,
	RudderStackClient,
} from '@inth/react-native/integrations';

export const connectAppRudderStack = (
	rudderStack: RudderStackClient,
	categoryMapping: RudderStackCategoryMapping,
	onError: (error: unknown) => void
): ConsentIntegration =>
	connectRudderStack(rudderStack, { categoryMapping, onError });
```

Wrap `@rudderstack/rudder-sdk-react-native` in `rudderstack-vendor.ts`:

```ts title="rudderstack-vendor.ts"
import rudderClient from '@rudderstack/rudder-sdk-react-native';

import { connectAppRudderStack } from './rudderstack-consent';

export const connectRudderStackVendor = (
	updateConsentFilter: (consent: {
		readonly allowedConsentIds: readonly string[];
		readonly deniedConsentIds: readonly string[];
	}) => void,
	onError: (error: unknown) => void
) =>
	connectAppRudderStack(
		{
			putOptOut: (optOut) => rudderClient.optOut(optOut),
			setConsent: updateConsentFilter,
		},
		{
			analytics: ['YOUR_ANALYTICS_CONSENT_ID'],
			marketing: ['YOUR_ADVERTISING_CONSENT_ID'],
		},
		onError
	);
```

### Handle reset and teardown

Call `syncAfterReset()` on Swift, `sync()` on Android, or `await consent.sync()` on React Native after reinitializing RudderStack. Calling `stop()`, `close()`, or `await consent.disconnect()` opts out (`putOptOut(true)`) and marks every mapped consent ID denied.

### Verify your app

1. Launch with no saved choice. Confirm `putOptOut(true)` runs and every mapped consent ID is in `deniedConsentIds`.
2. Grant `analytics` only. Confirm `YOUR_ANALYTICS_CONSENT_ID` moves to `allowedConsentIds` before `putOptOut(false)` runs.
3. Withdraw `analytics` when no other mapped category is granted. Confirm `putOptOut(true)` runs before all consent IDs switch back to `deniedConsentIds`.

Complete mobile verification for [Swift](../frameworks/swift/verify.md), [Android](https://inth.com/docs/sdk/android/verify), or [React Native](https://inth.com/docs/sdk/react-native/verify) on real devices.
