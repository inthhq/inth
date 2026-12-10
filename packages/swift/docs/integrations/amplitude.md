---
title: Amplitude
description: Gate Amplitude Browser SDK 2 on web consent or sync mobile
  Analytics opt-out with Inth in Swift, Kotlin, React Native, and Expo.
seoTitle: Amplitude consent for web and mobile with Inth
seoDescription: Load Amplitude Browser SDK 2 after measurement consent on web,
  or connect mobile opt-out in Swift, Android, React Native, and Expo with Inth.
icon: amplitude
group: integrations
---

Gate Amplitude Browser SDK 2 on [web consent](#web), or sync Amplitude Analytics opt-out in [Swift, Kotlin, React Native, and Expo apps](#mobile).

## Web

The `amplitude` helper blocks Amplitude Browser SDK 2 and keeps `window.amplitude` undefined until the visitor grants `analytics` consent. On withdrawal, Inth calls `amplitude.setOptOut(true)`, leaves the SDK mounted, and reloads the page by default.

### Configure Amplitude

Remove any existing Amplitude snippet or `init` call, then install `@inth/integrations`:

| Package manager | Command                          |
| :-------------- | :------------------------------- |
| npm             | `npm install @inth/integrations` |
| pnpm            | `pnpm add @inth/integrations`    |
| yarn            | `yarn add @inth/integrations`    |
| bun             | `bun add @inth/integrations`     |

```ts title="src/consent-scripts.ts"
import { amplitude } from '@inth/integrations/amplitude';

export const scripts = [amplitude({ apiKey: 'YOUR_PROJECT_API_KEY' })];
```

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

| Option        | Default                                                             | Behavior                                                                                                       |
| ------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `apiKey`      | Required                                                            | Project API key passed to `amplitude.init`. Trimmed automatically. Blank values log an error and skip loading. |
| `initOptions` | `{}`                                                                | Browser SDK 2 options passed as the second argument to `init`. Must be JSON-serializable.                      |
| `scriptUrl`   | `https://cdn.amplitude.com/libs/analytics-browser-2.44.4-min.js.gz` | Loader URL override. Pins Browser SDK 2 version `2.44.4`. Blank values use the default.                        |

### Loading and revocation

`amplitude` gates on `analytics`. On first grant, Inth creates the Browser SDK 2 queue stub, queues `init(apiKey, initOptions)` and `setOptOut(false)` to clear any opt-out cookie left by an earlier revocation, and loads the SDK.

On withdrawal, Inth calls `amplitude.setOptOut(true)` and keeps the script mounted because removing the tag does not stop the running client. Regranting before reload calls `setOptOut(false)` on the existing SDK without loading a second copy.

### Verify Amplitude

Filter DevTools Network by `cdn.amplitude.com`. Allow `analytics` and confirm `analytics-browser-2.44.4-min.js.gz` loads and a test event reaches Amplitude. Withdraw `analytics`, then allow it again on a reloaded page and confirm events resume.

Test in a private window with an opt-in policy. Open DevTools Network, disable the cache, and filter by the vendor's domain:

1. Load the page. No request goes to the vendor before you make a choice.
2. Click Reject, then reload. Still no request goes to the vendor.
3. Open Privacy settings and allow the helper's category. The vendor script loads without a page reload.
4. Turn the category off again and save. Inth reloads the page, and the reloaded page makes no vendor request.

Inth reloads on revocation because removing a `<script>` element does not stop code that already ran. Listeners, timers, and queued events stay active until the page unloads. If you set `reloadOnConsentRevoked: false`, stop the vendor yourself by registering a callback-only script whose `onConsentChange` calls the vendor's opt-out API, as shown in [custom integrations](https://inth.com/docs/sdk/integrations/building-integrations), and checking permission before your own event calls.

Reloading does not delete cookies the vendor already wrote. Configure cookie cleanup with [clear on revocation for your framework](./overview.md#vendor-switches-and-cookie-cleanup).

The helper lists its vendor in the preference dialog so visitors can switch it off inside an allowed category. See [vendor consent for your framework](./overview.md#vendor-switches-and-cookie-cleanup). For navigation and expiry checks, see [consent verification](https://inth.com/docs/sdk/guides/verify-consent).

## Mobile

The bundled Amplitude helper in `InthApple`, `inth-android`, and `@inth/react-native/integrations` syncs Analytics opt-out with Inth's `analytics` category by default. Pending or denied permission enables opt-out, and a grant disables opt-out. Your app installs Amplitude separately. Swift and Kotlin set the native `optOut` property, while React Native calls `setOptOut`.

### Before you start

Complete the [Swift](../frameworks/swift/quickstart.md), [Android](https://inth.com/docs/sdk/android/quickstart), or [React Native](https://inth.com/docs/sdk/react-native/quickstart) quickstart and add `analytics` to your native config and Inth policy. See mobile availability for [Swift](../frameworks/swift/availability.md), [Android](https://inth.com/docs/sdk/android/availability), or [React Native](https://inth.com/docs/sdk/react-native/availability).

Install the current [iOS Swift](https://amplitude.com/docs/sdks/analytics/ios/ios-swift-sdk), [Android Kotlin](https://amplitude.com/docs/sdks/analytics/android/android-kotlin-sdk), or [React Native](https://amplitude.com/docs/sdks/analytics/react-native/react-native-sdk) Analytics SDK, not the legacy maintenance library. Initialize Amplitude with `optOut` enabled and configure automatic tracking, ad IDs, location, and session replay separately. For strict startup gating, defer initialization behind a [native startup gate](https://inth.com/docs/sdk/react-native/native-behaviour) because a JS helper cannot block an earlier native initializer. Expo requires a custom native build, not Expo Go.

### Connect a Swift app

Create Amplitude with `optOut: true`, then construct and retain `AmplitudeConsentOwner` on every launch because Amplitude Swift does not persist `optOut`:

```swift title="AmplitudeConsentOwner.swift"
import AmplitudeSwift
import InthApple
import InthCore

final class AmplitudeConsentOwner {
    private let integration: AmplitudeIntegration

    init(core: ConsentCore, amplitude: Amplitude) {
        integration = AmplitudeIntegration(core: core) { amplitude.optOut = $0 }
    }

    func stop() { integration.cancel() }
    func syncAfterReset() { integration.sync() }
}
```

### Connect an Android app

Create Amplitude with `optOut = true`, then connect and retain the helper on your `Application`:

```kotlin title="AmplitudeConsent.kt"
import com.amplitude.android.Amplitude
import com.inth.android.integrations.AmplitudeIntegration
import com.inth.core.Inth

fun connectAmplitudeConsent(amplitude: Amplitude, onError: (Exception) -> Unit): AmplitudeIntegration {
	val core = checkNotNull(Inth.current) { "Install Inth before connecting Amplitude" }
	return AmplitudeIntegration(
		core = core,
		setOptOut = { amplitude.optOut = it },
		onError = onError,
	)
}
```

Both native helpers set `optOut` on the consent-publishing thread while Amplitude reads `optOut` on its own event queue with no ordering guarantee. Guard your own event calls on current permission so Amplitude does not process events fired during withdrawal under the prior value.

### Connect React Native or Expo

Copy the connection function into `amplitude-consent.ts`:

```ts title="amplitude-consent.ts"
import { connectAmplitude } from '@inth/react-native/integrations';
import type {
	AmplitudeClient,
	ConsentIntegration,
} from '@inth/react-native/integrations';

export const connectAppAmplitude = (
	amplitude: AmplitudeClient,
	onError: (error: unknown) => void
): ConsentIntegration => connectAmplitude(amplitude, { onError });
```

Connect the modular API after initializing that Amplitude instance and retain the handle for the app lifetime:

```ts
import { setOptOut } from '@amplitude/analytics-react-native';

const amplitudeConsent = connectAppAmplitude(
	{ setOptOut },
	reportAnalyticsError
);
await amplitudeConsent.ready;
```

For multiple projects, pass the target instance's `setOptOut` method through a closure instead of connecting the default singleton. Report automatic update failures in `onError`, and handle rejections from `ready`, `sync()`, and `disconnect()` at their call sites.

### Handle reset and teardown

After an Amplitude reset completes, call `syncAfterReset()` on Swift, `sync()` on Android, or `await amplitudeConsent.sync()` on React Native to reapply permission without recording a new choice. For final teardown, call `stop()`, `close()`, or `await amplitudeConsent.disconnect()` to detach and enable opt-out without logging the user out or rotating identity.

Opt-out stops collection of new covered events, but previously queued events can still upload and already-uploaded data requires Amplitude's retention or deletion controls.

### Verify your app

1. Launch with no saved choice and after Reject all. Confirm opt-out stays enabled.
2. Grant `analytics` and track a test event. Confirm it arrives.
3. Withdraw `analytics` and confirm Amplitude drops new events.
4. Relaunch after grant and refusal, toggle an unrelated category to confirm no extra opt-out call runs, then reset Amplitude and call `sync()`.

Checked against `@amplitude/analytics-react-native` `1.13.1`, `com.amplitude:analytics-android` `1.37.1`, and `AmplitudeSwift` `1.20.0`. Complete mobile verification for [Swift](../frameworks/swift/verify.md), [Android](https://inth.com/docs/sdk/android/verify), or [React Native](https://inth.com/docs/sdk/react-native/verify) on real devices.
