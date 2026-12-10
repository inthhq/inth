---
title: Mixpanel
description: Connect Mixpanel tracking to Inth consent on the web, Swift,
  Android, React Native, and Expo.
seoTitle: Mixpanel consent for web and mobile with Inth
seoDescription: Sync Mixpanel opt-in and opt-out tracking with Inth consent on
  web, Swift, Android, React Native, and Expo.
icon: mixpanel
group: integrations
---

Sync Mixpanel tracking with Inth `analytics` consent using the [web script helper](#web) or the [mobile SDK helpers](#mobile) for Swift, Android, React Native, and Expo. Startup and queue behavior differ by platform.

## Web

The `mixpanelAnalytics` helper loads Mixpanel on every page with `alwaysLoad` and calls `mixpanel.opt_in_tracking()` or `mixpanel.opt_out_tracking()` from `analytics` consent. On withdrawal, it calls `opt_out_tracking()`, keeps the SDK mounted, and Inth reloads the page by default.

### Configure Mixpanel

Copy the 32-character project token from your Mixpanel `init` snippet, then remove that snippet from your app so Mixpanel loads only through Inth.

| Package manager | Command                          |
| :-------------- | :------------------------------- |
| npm             | `npm install @inth/integrations` |
| pnpm            | `pnpm add @inth/integrations`    |
| yarn            | `yarn add @inth/integrations`    |
| bun             | `bun add @inth/integrations`     |

```ts title="src/consent-scripts.ts"
import { mixpanelAnalytics } from '@inth/integrations/mixpanel-analytics';

export const scripts = [
	mixpanelAnalytics({ token: '0123456789abcdef0123456789abcdef' }),
];
```

The helper sets `opt_out_tracking_by_default` and `opt_out_persistence_by_default` to `true`, so visitors without consent stay opted out with no tracked events, including pre-load queued `track` calls, and no stored visitor ID. Mixpanel still writes and removes an empty `mp_*` cookie during startup.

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

| Option        | Default                                                                       | Behavior                                                                                                        |
| ------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `token`       | Required                                                                      | 32-character hexadecimal project token, trimmed automatically. Any other value logs an error and skips loading. |
| `initOptions` | `{ opt_out_tracking_by_default: true, opt_out_persistence_by_default: true }` | Mixpanel config passed to `init`, merged over defaults. JSON-serializable values only.                          |
| `scriptUrl`   | `https://cdn.mxpnl.com/libs/mixpanel-2-latest.min.js`                         | Loader URL override.                                                                                            |

### Loading and revocation

`mixpanelAnalytics` uses `analytics` with `alwaysLoad`. Before load, the helper queues `opt_in_tracking()` when `analytics` is allowed or `opt_out_tracking()` otherwise. Mixpanel runs that call during `init` before queued `track` calls, so returning visitors with consent keep early events. Later consent changes call the matching method without removing the SDK.

Before load, the helper queues `track`, `identify`, `reset`, `register`, `opt_in_tracking`, and `opt_out_tracking` on the default instance. Named instances and `people.*` calls are not queued.

### Verify Mixpanel

1. In a private window with an opt-in policy, load the page. `cdn.mxpnl.com` loads before you choose, and `mixpanel.has_opted_out_tracking()` returns `true`.
2. Click Reject and reload. `has_opted_out_tracking()` stays `true`, and `mixpanel.track('Test')` sends no request.
3. Open Privacy settings and allow `analytics`. Without a reload, `has_opted_out_tracking()` returns `false` and tracking requests appear.
4. Turn `analytics` off and save. Inth reloads the page with Mixpanel opted out.

See [consent verification](https://inth.com/docs/sdk/guides/verify-consent) for navigation and hosting checks.

## Mobile

The bundled Mixpanel helper in `InthApple`, `inth-android`, and `@inth/react-native/integrations` submits opt-in and opt-out commands from `analytics` consent by default. Pending or denied permission submits opt-out; an allowed category submits opt-in. Your app installs Mixpanel separately.

### Before you start

Complete the [Swift](../frameworks/swift/quickstart.md), [Android](https://inth.com/docs/sdk/android/quickstart), or [React Native](https://inth.com/docs/sdk/react-native/quickstart) quickstart with `analytics` in your native configuration and Inth policy. Use the same installed engine for consent UI and analytics helpers. See mobile availability for [Swift](../frameworks/swift/availability.md), [Android](https://inth.com/docs/sdk/android/availability), or [React Native](https://inth.com/docs/sdk/react-native/availability).

Install Mixpanel for [Swift](https://mixpanel.github.io/mixpanel-swift/), [Android](https://mixpanel.github.io/mixpanel-android/), or [React Native](https://github.com/mixpanel/mixpanel-react-native). Start opted out and disable automatic tracking before optional collection can begin. Because persisted state can override startup defaults on later launches, defer vendor initialization behind a [native startup gate](https://inth.com/docs/sdk/react-native/native-behaviour) for strict startup control. A JavaScript connection cannot stop collection that started natively, and Expo requires a development or release build rather than Expo Go.

### Connect Swift

Add this owner to your app target:

```swift title="MixpanelOwner.swift"
import InthApple
import InthCore

final class MixpanelOwner {
    private let consent: MixpanelIntegration

    init(
        core: ConsentCore,
        optInTracking: @escaping @Sendable () -> Void,
        optOutTracking: @escaping @Sendable () -> Void
    ) {
        consent = MixpanelIntegration(
            core: core,
            optInTracking: optInTracking,
            optOutTracking: optOutTracking
        )
    }

    func stop() { consent.cancel() }
    func syncAfterCompletedReset() { consent.sync() }
}
```

After Inth installation and permitted vendor setup, connect the configured instance with your installed `ConsentCore`:

```swift
@preconcurrency import Mixpanel

let mixpanel = Mixpanel.mainInstance()
let mixpanelOwner = MixpanelOwner(
    core: core,
    optInTracking: { mixpanel.optInTracking() },
    optOutTracking: { mixpanel.optOutTracking() }
)
```

Retain `mixpanelOwner` for the analytics lifetime. Swift 6 needs `@preconcurrency import Mixpanel` because this client does not declare `Sendable`. Call the Mixpanel methods directly in the callbacks; adding another dispatch queue can reorder grants and withdrawals.

### Connect Android

Add this function to your app and replace the sample package name:

```kotlin title="MixpanelConsent.kt"
package com.inth.demo

import com.inth.android.integrations.MixpanelIntegration
import com.inth.core.Inth

fun connectAppMixpanel(
	optInTracking: () -> Unit,
	optOutTracking: () -> Unit,
	onError: (Exception) -> Unit,
): MixpanelIntegration {
	val core = checkNotNull(Inth.current) { "Install Inth before connecting analytics" }
	return MixpanelIntegration(
		core = core,
		optInTracking = optInTracking,
		optOutTracking = optOutTracking,
		onError = onError,
	)
}
```

Connect the same initialized `MixpanelAPI` instance used for app events:

```kotlin
val mixpanelConsent = connectAppMixpanel(
	optInTracking = { mixpanel.optInTracking() },
	optOutTracking = { mixpanel.optOutTracking() },
	onError = ::reportAnalyticsError,
)
```

Retain the connection on your `Application` or analytics service, not an `Activity`, because the native core keeps applying consent until `close()`. Keep `onError` safe while analytics is disabled and non-throwing. Automatic callback failures go to `onError`, while construction, `sync()`, and `close()` can throw directly.

### Connect React Native or Expo

Copy this function into `mixpanel-consent.ts`:

```ts title="mixpanel-consent.ts"
import { connectMixpanel } from '@inth/react-native/integrations';
import type {
	ConsentIntegration,
	MixpanelClient,
} from '@inth/react-native/integrations';

export const connectAppMixpanel = (
	mixpanel: MixpanelClient,
	onError: (error: unknown) => void
): ConsentIntegration => connectMixpanel(mixpanel, { onError });
```

Connect your initialized Mixpanel instance at startup and retain the handle:

```ts
const mixpanelConsent = connectAppMixpanel(mixpanel, reportAnalyticsError);
await mixpanelConsent.ready;
```

Handle callback errors in `onError` and rejections from `ready`, `sync()`, and `disconnect()`. In Mixpanel RN `4.0.0`, opt-in and opt-out return `void` and discard native promises. Inth serializes their submission, but its promises cannot confirm native queue completion or report dropped native errors. Guard app-side event calls on current permission.

### Handle opt-in, reset, and teardown

Mixpanel's opt-in API emits `$opt_in`. Inth skips unchanged permissions, while construction with an existing grant, a later grant, and explicit `sync()` submit opt-in. Call `sync()` after an app-owned vendor reset finishes, not on every render or navigation.

Swift queues commands internally without a completion barrier, and opt-out can flush older events and profile changes. Android opt-out clears pending event queues and local user data. Do not assume identical queue or identity behavior across platforms, and do not add a flush before withdrawal.

For teardown, call Swift `stop()`, Kotlin `close()`, or `await mixpanelConsent.disconnect()` to detach consent observation and submit opt-out. None of these delete data Mixpanel already received.

### Verify your app

Test pending permission and refusal before any optional event call, then grant, send an intentional event, and withdraw. Check relaunch after both grant and refusal. Run a vendor reset, call `sync()`, and inspect identity, `$opt_in` events, and queued versus newly accepted traffic.

Checked against Mixpanel Swift `7.0.0`, Android `8.11.1`, and RN `4.0.0`. Unit tests prove native authority and command ordering rather than delivery, native queue completion, or device startup traffic. Complete mobile verification for [Swift](../frameworks/swift/verify.md), [Android](https://inth.com/docs/sdk/android/verify), or [React Native](https://inth.com/docs/sdk/react-native/verify) on real vendor builds.
