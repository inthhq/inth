---
title: Segment
description: Gate Segment Analytics.js on web consent or sync mobile
  categoryPreferences and opt-out with Inth in Swift, Kotlin, React Native, and
  Expo.
seoTitle: Segment consent for web and mobile with Inth
seoDescription: Gate Segment Analytics.js on web analytics consent, or sync
  mobile destination categoryPreferences with Inth in Swift, Android, React
  Native, and Expo.
icon: segment
group: integrations
---

Gate Segment Analytics.js on [web consent](#web), or sync Segment mobile `categoryPreferences` and opt-out in [Swift, Kotlin, React Native, and Expo apps](#mobile).

## Web

The `segment` helper keeps Segment Analytics.js off the page and `window.analytics` undefined until `analytics` is granted. On grant, it queues a `page()` call and loads Analytics.js. It sends no consent signal to Segment, and on withdrawal Inth removes the script element and reloads the page by default.

### Configure Segment

Copy the write key from your Segment JavaScript source. The helper builds the loader URL from it.

| Package manager | Command                          |
| :-------------- | :------------------------------- |
| npm             | `npm install @inth/integrations` |
| pnpm            | `pnpm add @inth/integrations`    |
| yarn            | `yarn add @inth/integrations`    |
| bun             | `bun add @inth/integrations`     |

```ts title="src/consent-scripts.ts"
import { segment } from '@inth/integrations/segment';

export const scripts = [segment({ writeKey: 'YOUR_SOURCE_WRITE_KEY' })];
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

| Option          | Default                                                               | Behavior                                                                                                |
| --------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `writeKey`      | Required                                                              | Source write key, trimmed. Blank values log an error and skip loading.                                  |
| `loadOptions`   | `{}`                                                                  | Set as `window.analytics._loadOptions` before the loader runs. Analytics.js reads it on initialization. |
| `trackPageView` | `true`                                                                | Queues one `analytics.page()` call before the loader. Set `false` to send page views yourself.          |
| `scriptUrl`     | `https://cdn.segment.com/analytics.js/v1/<writeKey>/analytics.min.js` | Loader URL override. Blank values use the default.                                                      |

### Loading and revocation

`segment` uses the `analytics` category. Before grant, Inth defines no `window.analytics` and makes no Segment requests. On grant, it creates the `window.analytics` queue with `track`, `page`, `identify`, `group`, `alias`, and `reset`, sets `_loadOptions`, queues the page view, and loads Analytics.js. On revocation, the helper removes the script element and calls no Segment API.

Segment forwards events to every destination enabled on the source. An `analytics` grant does not cover a destination that requires `marketing` permission. Configure destination consent in Segment, or load that vendor with its own Inth helper instead.

### Guard your own Segment calls

The helper sends only the initial page view. Because `window.analytics` remains defined after revocation, check `analytics` permission from your framework, such as `useConsent('analytics')` in React, before calling `track`, `identify`, or client-side router `page()` calls:

```ts title="src/track-signup.ts"
export function trackSignup(analyticsAllowed: boolean, plan: string) {
	if (!analyticsAllowed || !window.analytics) return;
	window.analytics.track('Signup', { plan });
}
```

### Verify Segment

1. Allow `analytics` and confirm `analytics.min.js` loads from `cdn.segment.com` with your write key in the path and sends a page call to `api.segment.io`.
2. Confirm each browser destination enabled on the source loads only under the permission it requires.
3. Revoke `analytics` and confirm `trackSignup` sends nothing before the page reloads.

Test in a private window with an opt-in policy. Open DevTools Network, disable the cache, and filter by the vendor's domain:

1. Load the page. No request goes to the vendor before you make a choice.
2. Click Reject, then reload. Still no request goes to the vendor.
3. Open Privacy settings and allow the helper's category. The vendor script loads without a page reload.
4. Turn the category off again and save. Inth reloads the page, and the reloaded page makes no vendor request.

Inth reloads on revocation because removing a `<script>` element does not stop code that already ran. Listeners, timers, and queued events stay active until the page unloads. If you set `reloadOnConsentRevoked: false`, stop the vendor yourself by registering a callback-only script whose `onConsentChange` calls the vendor's opt-out API, as shown in [custom integrations](https://inth.com/docs/sdk/integrations/building-integrations), and checking permission before your own event calls.

Reloading does not delete cookies the vendor already wrote. Configure cookie cleanup with [clear on revocation for your framework](./overview.md#vendor-switches-and-cookie-cleanup).

The helper lists its vendor in the preference dialog so visitors can switch it off inside an allowed category. See [vendor consent for your framework](./overview.md#vendor-switches-and-cookie-cleanup). For navigation and expiry checks, see [consent verification](https://inth.com/docs/sdk/guides/verify-consent).

## Mobile

The bundled Segment helper in `InthApple`, `inth-android`, `@inth/react-native/integrations`, and `@inth/nitro-ui/integrations` maps Inth's per-category effective permissions to Segment's `categoryPreferences` map (used by Segment's Consent Manager plugin) and an optional SDK enable toggle. Pending, denied, and detached states set every mapped category to `false`. Your app installs Segment separately.

When `setEnabled` is supplied, the helper updates `categoryPreferences` before enabling Segment on grant, and disables Segment before sending all-`false` preferences when all mapped categories are denied. If one Segment category ID is mapped under multiple Inth categories, all of them must be granted for that ID to be `true`.

### Before you start

Complete the [Swift](../frameworks/swift/quickstart.md), [Android](https://inth.com/docs/sdk/android/quickstart), or [React Native](https://inth.com/docs/sdk/react-native/quickstart) quickstart and add every mapped category to your Inth policy and native configuration. Install Segment's Swift, Kotlin, or React Native SDK and its consent plugin separately.

### Connect a Swift app

```swift title="SegmentConsentOwner.swift"
import InthApple
import InthCore
import Segment

final class SegmentConsentOwner {
    private let integration: SegmentIntegration

    init(
        core: ConsentCore,
        analytics: Analytics,
        notifyConsentChange: @escaping @Sendable ([String: Bool]) -> Void
    ) {
        integration = SegmentIntegration(
            core: core,
            categoryMapping: [
                .analytics: ["Analytics"],
                .marketing: ["Advertising"],
            ],
            setCategoryPreferences: notifyConsentChange,
            setEnabled: { analytics.enabled = $0 }
        )
    }

    func stop() { integration.cancel() }
    func syncAfterReset() { integration.sync() }
}
```

### Connect an Android app

```kotlin title="SegmentConsent.kt"
import com.inth.android.integrations.SegmentIntegration
import com.inth.core.Inth
import com.inth.core.model.ConsentCategory
import com.segment.analytics.kotlin.core.Analytics

fun connectSegmentConsent(
	analytics: Analytics,
	notifyConsentChange: (Map<String, Boolean>) -> Unit,
	onError: (Exception) -> Unit,
): SegmentIntegration {
	val core = checkNotNull(Inth.current) { "Install Inth before connecting Segment" }
	return SegmentIntegration(
		core = core,
		categoryMapping = mapOf(
			ConsentCategory.ANALYTICS to listOf("Analytics"),
			ConsentCategory.MARKETING to listOf("Advertising"),
		),
		setCategoryPreferences = notifyConsentChange,
		setEnabled = { analytics.enabled = it },
		onError = onError,
	)
}
```

### Connect React Native or Expo

Copy the connection function into `segment-consent.ts`:

```ts title="segment-consent.ts"
import { connectSegment } from '@inth/react-native/integrations';
import type {
	ConsentIntegration,
	SegmentCategoryMapping,
	SegmentClient,
} from '@inth/react-native/integrations';

export const connectAppSegment = (
	segment: SegmentClient,
	categoryMapping: SegmentCategoryMapping,
	onError: (error: unknown) => void
): ConsentIntegration => connectSegment(segment, { categoryMapping, onError });
```

Wire your Segment consent provider in `segment-vendor.ts`:

```ts title="segment-vendor.ts"
import { consentProvider } from './segment-client';
import { connectAppSegment } from './segment-consent';

export const connectSegmentVendor = (onError: (error: unknown) => void) =>
	connectAppSegment(
		{
			setCategoryPreferences: (preferences) =>
				consentProvider.setCategoryPreferences(preferences),
		},
		{ analytics: ['Analytics'], marketing: ['Advertising'] },
		onError
	);
```

### Handle reset and teardown

Call `syncAfterReset()` on Swift, `sync()` on Android, or `await consent.sync()` on React Native after recreating your Segment client. Calling `stop()`, `close()`, or `await consent.disconnect()` disables Segment (if `setEnabled` was supplied) and sets every mapped category preference to `false`.

### Verify your app

1. Launch with no saved choice. Confirm all mapped Segment category preferences are `false` and `enabled` is `false`.
2. Grant `analytics` only. Confirm `Analytics` turns `true` while `Advertising` stays `false`, and `enabled` turns `true` after preferences update.
3. Grant `marketing`. Confirm `Advertising` turns `true` without re-calling `setEnabled`.
4. Withdraw all optional categories. Confirm `enabled` turns `false` before all preferences switch back to `false`.

Complete mobile verification for [Swift](../frameworks/swift/verify.md), [Android](https://inth.com/docs/sdk/android/verify), or [React Native](https://inth.com/docs/sdk/react-native/verify) on real devices.
