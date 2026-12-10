---
title: PostHog
description: Gate PostHog analytics with Inth on web, Swift, Kotlin, React Native and Expo.
seoTitle: PostHog consent for web and mobile with Inth
seoDescription: Connect PostHog capture to Inth consent permissions on web and
  mobile with startup, opt-in, withdrawal and reset handling.
icon: posthog
group: integrations
---

Connect PostHog capture to Inth `analytics` consent on [the web](#web) or in [Swift, Android, React Native, and Expo apps](#mobile). Web setup uses `@inth/integrations/posthog`; mobile helpers ship in `InthApple`, `inth-android`, `@inth/react-native/integrations`, and `@inth/nitro-ui/integrations`.

## Web

By default, `posthog` loads `array.js` on every page with `loadMode: 'always'`, calling `opt_out_capturing()` while `analytics` is denied and `opt_in_capturing()` when allowed. Default `cookieless_mode: 'on_reject'` switches PostHog to cookieless capture after refusal. Set `loadMode: 'after-consent'` to block `array.js` until consent is granted, and `cookieless_mode: 'never'` to stop capture on refusal.

### Configure PostHog

Install `@inth/integrations` and create `src/consent-scripts.ts` with your `phc_` project token and region:

| Package manager | Command                          |
| :-------------- | :------------------------------- |
| npm             | `npm install @inth/integrations` |
| pnpm            | `pnpm add @inth/integrations`    |
| yarn            | `yarn add @inth/integrations`    |
| bun             | `bun add @inth/integrations`     |

```ts title="src/consent-scripts.ts"
import { posthog } from '@inth/integrations/posthog';

export const scripts = [
	posthog({
		id: 'phc_YOUR_PROJECT_TOKEN',
		region: 'eu',
		loadMode: 'after-consent',
		initOptions: { cookieless_mode: 'never' },
	}),
];
```

Remove any standalone `posthog-js` initializer, framework plugin, or array snippet. If your app already bundles `posthog-js`, follow [use an existing PostHog SDK](#use-an-existing-posthog-sdk) instead.

### Register the scripts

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

| Option                  | Default                                                    | Behavior                                                                                                      |
| ----------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `id`                    | Required                                                   | Project token starting with `phc_`. Trimmed automatically; blank values log an error and skip loading.        |
| `region`                | `'eu'`                                                     | `'eu'` or `'us'`. Selects default API, UI, and loader hosts.                                                  |
| `apiHost`               | `https://eu.i.posthog.com`                                 | Custom API host or reverse proxy. Without `scriptUrl`, the loader URL becomes `<apiHost>/static/array.js`.    |
| `uiHost`                | Region UI host                                             | UI host such as `https://eu.posthog.com`. Defaults to `apiHost` when set without `region`.                    |
| `scriptUrl`             | `https://eu-assets.i.posthog.com/static/array.js`          | Loader URL override. Blank values fall back to the default.                                                   |
| `loadMode`              | `'always'`                                                 | `'always'`, `'after-consent'`, or `'disabled'`.                                                               |
| `features.surveys`      | Unset                                                      | `false` sets `disable_surveys: true` and skips `surveys.js`.                                                  |
| `features.heatmaps`     | Unset                                                      | Sets `capture_heatmaps`.                                                                                      |
| `features.deadClicks`   | Unset                                                      | Sets `capture_dead_clicks`.                                                                                   |
| `features.webVitals`    | Unset                                                      | Sets `capture_performance: { web_vitals }`.                                                                   |
| `features.featureFlags` | Unset                                                      | `false` sets `advanced_disable_feature_flags: true` and stops `/flags` requests.                              |
| `initOptions`           | `{ cookieless_mode: 'on_reject', defaults: '2026-01-30' }` | Passed to `posthog.init`, merged over defaults and `features`. Set hosts with `apiHost` and `uiHost` instead. |

### Loading and revocation

| `loadMode`        | When PostHog loads                | Consent sync                                                                |
| ----------------- | --------------------------------- | --------------------------------------------------------------------------- |
| `'always'`        | Every page, before consent        | Calls `opt_in_capturing` or `opt_out_capturing` at load and on every change |
| `'after-consent'` | Only while `analytics` is allowed | Calls `opt_in_capturing` at load and `opt_out_capturing` on revocation      |
| `'disabled'`      | Never                             | None; returns an empty callback-only script                                 |

With `'after-consent'`, if refusal arrives while `array.js` is still downloading, Inth removes the element and clears PostHog's queued init so no events fire or cookies write. Default `cookieless_mode: 'on_reject'` requires server hashing enabled in PostHog; see [PostHog's cookieless guide](https://posthog.com/tutorials/cookieless-tracking). Pass `cookieless_mode: 'never'` to stop capture on refusal.

### Turn off features you do not use

Disable unused PostHog modules through `features` to cut bundle size and network requests:

```ts
posthog({
	id: 'phc_YOUR_PROJECT_TOKEN',
	region: 'eu',
	loadMode: 'after-consent',
	features: {
		surveys: false,
		heatmaps: false,
		deadClicks: false,
		webVitals: false,
		featureFlags: false,
	},
});
```

| Switch         | `false` sets                                 | What PostHog skips                                                           |
| -------------- | -------------------------------------------- | ---------------------------------------------------------------------------- |
| `surveys`      | `disable_surveys: true`                      | `surveys.js`, about 29 KB brotli                                             |
| `heatmaps`     | `capture_heatmaps: false`                    | Heatmap capture; with `deadClicks: false`, also `dead-clicks-autocapture.js` |
| `deadClicks`   | `capture_dead_clicks: false`                 | `dead-clicks-autocapture.js`, about 8 KB, when heatmaps are also off         |
| `webVitals`    | `capture_performance: { web_vitals: false }` | `web-vitals-with-attribution.js`, about 6 KB                                 |
| `featureFlags` | `advanced_disable_feature_flags: true`       | `/flags` requests; remote config still loads                                 |

Option caveats:

* Use `advanced_disable_feature_flags: true`, not `advanced_disable_flags: true`, which disables remote config and stops Session Replay.
* Turning off feature flags stops flag-targeted surveys. Leave `featureFlags` unset and pass `advanced_only_evaluate_survey_feature_flags: true` in `initOptions` if you need them.
* `surveys.js` still downloads unless `surveys: false` is set. Both `heatmaps: false` and `deadClicks: false` are required to skip `dead-clicks-autocapture.js`.
* Pass `disable_product_tours: true` or `capture_exceptions: false` in `initOptions` to disable those modules regardless of project settings.

### Guard your own capture calls

`window.posthog` exists before the SDK loads, so check current `analytics` permission from your framework, such as `useConsent('analytics')` in React, before calling `capture`:

```ts title="src/track-signup.ts"
export function trackSignupStarted(analyticsAllowed: boolean) {
	if (!analyticsAllowed) return;
	window.posthog?.capture('signup_started');
}
```

### Use an existing PostHog SDK

If your app already bundles `posthog-js`, initialize it with `opt_out_capturing_by_default: true` and `cookieless_mode: 'never'`, then register a callback-only script instead of the helper:

```ts title="src/posthog-consent.ts"
import type { Script, ScriptCallbackInfo } from '@inth/react';

type PostHogConsentApi = {
	opt_in_capturing: () => unknown;
	opt_out_capturing: () => unknown;
};

export function posthogConsent(instance: PostHogConsentApi): Script {
	const sync = ({ hasConsent }: ScriptCallbackInfo) => {
		if (hasConsent) instance.opt_in_capturing();
		else instance.opt_out_capturing();
	};

	return {
		id: 'posthog-sdk-consent',
		category: 'analytics',
		callbackOnly: true,
		alwaysLoad: true,
		onBeforeLoad: sync,
		onConsentChange: sync,
	};
}
```

Add `posthogConsent(posthog)` to your `scripts` array. `callbackOnly: true` skips script injection, and `alwaysLoad: true` runs `sync` on first load even while denied. Pass module-disabling options from [turn off features you do not use](#turn-off-features-you-do-not-use) directly to your own `posthog.init`.

For banner experiment tracking in PostHog, forward `onSurfaceShown` and `onChoiceRecorded` as shown in [banner experiments](https://inth.com/docs/sdk/guides/banner-experiments#send-the-events-to-your-own-analytics-too).

### Verify PostHog

With `loadMode: 'after-consent'`, allow `analytics` and confirm `array.js` loads and capture requests reach your API host. Trigger a guarded event and verify it sends. With `loadMode: 'always'`, `array.js` loads immediately; confirm no capture requests fire while denied unless cookieless capture is enabled. If you disabled `features`, filter DevTools Network by `posthog` and confirm disabled modules and `/flags` are absent.

Test in a private window with an opt-in policy. Open DevTools Network, disable the cache, and filter by the vendor's domain:

1. Load the page. No request goes to the vendor before you make a choice.
2. Click Reject, then reload. Still no request goes to the vendor.
3. Open Privacy settings and allow the helper's category. The vendor script loads without a page reload.
4. Turn the category off again and save. Inth reloads the page, and the reloaded page makes no vendor request.

Inth reloads on revocation because removing a `<script>` element does not stop code that already ran. Listeners, timers, and queued events stay active until the page unloads. If you set `reloadOnConsentRevoked: false`, stop the vendor yourself by registering a callback-only script whose `onConsentChange` calls the vendor's opt-out API, as shown in [custom integrations](https://inth.com/docs/sdk/integrations/building-integrations), and checking permission before your own event calls.

Reloading does not delete cookies the vendor already wrote. Configure cookie cleanup with [clear on revocation for your framework](./overview.md#vendor-switches-and-cookie-cleanup).

The helper lists its vendor in the preference dialog so visitors can switch it off inside an allowed category. See [vendor consent for your framework](./overview.md#vendor-switches-and-cookie-cleanup). For navigation and expiry checks, see [consent verification](https://inth.com/docs/sdk/guides/verify-consent).

## Mobile

The bundled mobile helper keeps your configured PostHog client in sync with Inth's `analytics` category: opting in when granted and opting out while pending, denied, or closed.

**Prerequisites**

* Complete the [Swift](../frameworks/swift/quickstart.md), [Android](https://inth.com/docs/sdk/android/quickstart), or [React Native](https://inth.com/docs/sdk/react-native/quickstart) quickstart. See mobile availability for [Swift](../frameworks/swift/availability.md), [Android](https://inth.com/docs/sdk/android/availability), or [React Native](https://inth.com/docs/sdk/react-native/availability).
* Install PostHog using its [iOS](https://posthog.com/docs/libraries/ios), [Android](https://posthog.com/docs/libraries/android), or [React Native](https://posthog.com/docs/libraries/react-native) guide.
* Keep session replay, surveys, error capture, and lifecycle autocapture disabled initially until scoped separately.

### Startup rules

Set `optOut = true` in native config or `defaultOptIn: false` in React Native. Earlier persisted opt-ins override defaults, so reconcile with Inth on every launch.

Opt-out stops event capture, not remote config or `/flags` requests. If your policy forbids all PostHog traffic before consent, defer constructing the client behind a [native startup gate](https://inth.com/docs/sdk/react-native/native-behaviour), then connect the helper once created. For Expo, rebuild the native binary; Expo Go does not load Inth's native engine.

### Automatic setup

Inth can drive the native PostHog SDK without manual helper code. At launch, Inth looks up `PostHogSDK.shared` on iOS or `com.posthog.PostHog` on Android at runtime and connects it to the same `PostHogIntegration` helper (`analytics` category). Inth does not link PostHog; if the SDK is missing or unsupported, Inth logs one warning and skips it. Use automatic setup or the manual helper below, not both.

**Expo.** Add `posthog` to `integrations` in `app.json` and run prebuild:

```json title="app.json"
{
	"plugins": [
		[
			"@inth/react-native",
			{
				"projectUrl": "https://your-project.inth.app",
				"integrations": ["posthog"]
			}
		]
	]
}
```

Prebuild writes `com.inth.INTEGRATIONS` on Android and `com.inth.integrations` in `Info.plist` on iOS. Keep PostHog initialized with `optOut = true` (native) so capture stays off until Inth connects. Note that `posthog-react-native` creates a JavaScript `PostHog` instance rather than driving the native `PostHogSDK.shared` / `com.posthog.PostHog` singleton; if you use `posthog-react-native` from JavaScript, connect it with [Connect React Native or Expo](#connect-react-native-or-expo) instead.

**iOS (Swift).** Add `.posthog` to `InthAppleConfiguration`:

```swift
var configuration = InthAppleConfiguration(projectURL: "https://your-project.inth.app")
configuration.automaticIntegrations = [.posthog]
let core = try InthApple.install(configuration)
```

In bare React Native on iOS with the native PostHog SDK, list `posthog` in `com.inth.integrations` in `Info.plist`.

**Android (Kotlin).** Add `AutomaticIntegration.POSTHOG` to `NativeConfig`:

```kotlin
InthAndroid.install(
	this,
	NativeConfig(
		projectUrl = "https://your-project.inth.app",
		automaticIntegrations = setOf(AutomaticIntegration.POSTHOG),
	),
)
```

Or declare it in `AndroidManifest.xml` inside `<application>`:

```xml title="AndroidManifest.xml"
<meta-data
	android:name="com.inth.INTEGRATIONS"
	android:value="posthog" />
```

On Android, Inth connects after `Application.onCreate` returns, once `PostHogAndroid.setup` has run. Consumer R8 rules in `inth-android` keep `com.posthog.PostHog.optIn()` and `optOut()` in minified builds.

### Connect a Swift app

Add `PostHogOwner.swift` to your app target:

```swift title="PostHogOwner.swift"
import InthApple
import InthCore

final class PostHogOwner {
    private let consent: PostHogIntegration

    init(
        core: ConsentCore,
        optIn: @escaping @Sendable () -> Void,
        optOut: @escaping @Sendable () -> Void
    ) {
        consent = PostHogIntegration(core: core, optIn: optIn, optOut: optOut)
    }

    func stop() { consent.cancel() }
    func syncAfterReset() { consent.sync() }
}
```

Construct and retain one `PostHogOwner` on your app's service owner after installing Inth and configuring PostHog:

```swift
import PostHog

let posthogOwner = PostHogOwner(
    core: core,
    optIn: { PostHogSDK.shared.optIn() },
    optOut: { PostHogSDK.shared.optOut() }
)
```

Pass the direct vendor calls without dispatching async tasks so grants and withdrawals stay ordered. Releasing the owner cancels observation and opts out.

### Connect an Android app

Add this helper to your Kotlin source directory:

```kotlin title="PostHogConsent.kt"
package com.inth.demo

import com.inth.android.integrations.PostHogIntegration
import com.inth.core.Inth

fun connectAppPostHog(
	optIn: () -> Unit,
	optOut: () -> Unit,
	onError: (Exception) -> Unit,
): PostHogIntegration {
	val core = checkNotNull(Inth.current) { "Install Inth before connecting analytics" }
	return PostHogIntegration(core = core, optIn = optIn, optOut = optOut, onError = onError)
}
```

Call it after native installation and retain `posthogConsent` on your application or service owner, not an Activity:

```kotlin
import com.posthog.PostHog

val posthogConsent = connectAppPostHog(
	optIn = { PostHog.optIn() },
	optOut = { PostHog.optOut() },
	onError = ::reportAnalyticsError,
)
```

`onError` receives vendor exceptions during consent updates and must not throw. Handle exceptions from construction, `sync()`, and `close()` at their call sites.

### Connect React Native or Expo

Add this helper to `posthog-consent.ts`:

```ts title="posthog-consent.ts"
import { connectPostHog } from '@inth/react-native/integrations';
import type {
	ConsentIntegration,
	PostHogClient,
} from '@inth/react-native/integrations';

export const connectAppPostHog = (
	posthog: PostHogClient,
	onError: (error: unknown) => void
): ConsentIntegration => connectPostHog(posthog, { onError });
```

Retain one app-lifetime connection and await `ready` during startup:

```ts
const posthogConsent = connectAppPostHog(posthog, reportAnalyticsError);
await posthogConsent.ready;
```

When creating the React Native client, disable extra automatic features:

```ts
import { PostHog } from 'posthog-react-native';

const posthog = new PostHog('YOUR_POSTHOG_PROJECT_TOKEN', {
	host: 'https://eu.i.posthog.com',
	defaultOptIn: false,
	preloadFeatureFlags: false,
	disableRemoteFeatureFlags: true,
	enableSessionReplay: false,
	captureAppLifecycleEvents: false,
	disableSurveys: true,
});
```

Handle errors in `onError` and on `ready`, `sync()`, and `disconnect()` promises. If opt-out fails, do not assume capture stopped.

### Apps set up with the EAS PostHog integration

`eas integrations:posthog:connect` installs `posthog-react-native`, adds the `posthog-react-native/expo` config plugin for build-time symbol uploads, and writes `EXPO_PUBLIC_POSTHOG_API_KEY` and `EXPO_PUBLIC_POSTHOG_HOST` to `.env.local` and EAS env vars. It does not initialize PostHog.

Do not pass your project token directly to `PostHogProvider`, which creates a client with capture enabled. Create one client yourself with capture off and immediately opt out so earlier persisted opt-ins cannot override `defaultOptIn: false`:

```ts title="posthog-client.ts"
import { PostHog } from 'posthog-react-native';

// `eas integrations:posthog:connect` writes these to .env.local and to the
// project's EAS environment variables.
const projectToken = process.env.EXPO_PUBLIC_POSTHOG_API_KEY;
const host = process.env.EXPO_PUBLIC_POSTHOG_HOST;

if (!projectToken || !host) {
	throw new Error(
		'Set EXPO_PUBLIC_POSTHOG_API_KEY and EXPO_PUBLIC_POSTHOG_HOST.'
	);
}

export const posthog = new PostHog(projectToken, {
	captureAppLifecycleEvents: false,
	defaultOptIn: false,
	disableRemoteFeatureFlags: true,
	disableSurveys: true,
	enableSessionReplay: false,
	host,
	preloadFeatureFlags: false,
});

// An opt-in PostHog stored before this app used Inth outranks `defaultOptIn`.
// Opt out before anything can capture; PostHog queues this ahead of later
// calls, and Inth opts back in once measurement is granted.
const optOutStoredChoice = async () => {
	try {
		await posthog.optOut();
	} catch {
		// PostHog could not load or save its storage. The Inth connection's
		// first sync opts out again and reports that failure to its `onError`.
	}
};
void optOutStoredChoice();
```

Pass that instance to `PostHogProvider` with `autocapture={false}`:

```tsx title="posthog-root.tsx"
import { PostHogProvider } from 'posthog-react-native';
import type { ReactNode } from 'react';

import { posthog } from './posthog-client';

export const PostHogRoot = ({ children }: { readonly children: ReactNode }) => (
	<PostHogProvider client={posthog} autocapture={false}>
		{children}
	</PostHogProvider>
);
```

Connect the same `posthog` instance using [Connect React Native or Expo](#connect-react-native-or-expo). Keep session replay disabled until scoped and tested.

### Reset, teardown, and verification

After calling PostHog's reset API, call `syncAfterReset()` in Swift, `sync()` in Kotlin, or `await posthogConsent.sync()` in React Native to reapply current permission without recording a new choice. For final teardown, call `stop()`, `close()`, or `disconnect()`. Opt-out does not delete historical or already-queued events.

Verify on a real build using mobile verification for [Swift](../frameworks/swift/verify.md), [Android](https://inth.com/docs/sdk/android/verify), or [React Native](https://inth.com/docs/sdk/react-native/verify):

1. Launch with no saved choice and confirm capture stays opted out while pending and after Reject all.
2. Grant `analytics`, confirm opt-in, and capture a test event.
3. Withdraw `analytics` and confirm new capture calls are refused.
4. Relaunch after both grant and refusal to verify persisted PostHog state and native startup.
5. Reset PostHog, call `sync()`, and confirm permission reapplies without writing a new consent record.
