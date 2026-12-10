---
title: Sentry
description: Gate Sentry error monitoring, user data, and Session Replay on
  consent in web and mobile apps with Inth.
seoTitle: Sentry consent for web and mobile with Inth
seoDescription: Connect Sentry error monitoring, user data, and Session Replay
  to Inth on web, Swift, Android, React Native, and Expo.
icon: sentry
group: integrations
---

Use the [web integration](#web) for browser error monitoring, user data, and Session Replay. In [Swift, Android, React Native, and Expo apps](#mobile), the bundled helper controls manual Session Replay only while your app owns crash reporting, profiling, and user data.

## Web

With `dsn` and the default `loadMode: 'always'`, `sentry` loads the Sentry CDN bundle before consent under `necessary`. While `analytics` is denied, events omit user data, cookies, headers, and inferred IP, and Replay stays off. With `loadMode: 'after-consent'`, Sentry runs only while `analytics` is allowed.

### Configure Sentry

Remove existing Sentry Loader Script or CDN tags first.

| Package manager | Command                          |
| :-------------- | :------------------------------- |
| npm             | `npm install @inth/integrations` |
| pnpm            | `pnpm add @inth/integrations`    |
| yarn            | `yarn add @inth/integrations`    |
| bun             | `bun add @inth/integrations`     |

```ts title="src/consent-scripts.ts"
import { sentry } from '@inth/integrations/sentry';

export const scripts = [
	sentry({
		dsn: 'https://your-key@o0.ingest.sentry.io/0',
		initOptions: {
			release: 'my-app@1.0.0',
			replaysOnErrorSampleRate: 1,
			replaysSessionSampleRate: 0.1,
			tracesSampleRate: 0.1,
		},
	}),
];
```

The default CDN SDK is `11.4.0` (`bundle.min.js`, or `bundle.tracing.min.js` when traces are sampled). `replay.min.js` loads after consent when a Replay sample rate is above `0`.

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

### Use your own Sentry SDK

Supported browser SDKs are `^10.67.0 || ^11.0.0`, including framework SDKs. Version `10.67.0` added `stop({ flush: false })` to discard pending recordings on withdrawal.

Split Replay into its own module:

```ts title="src/sentry-replay.ts"
import { replayIntegration } from '@sentry/browser';

export const createReplay = () =>
	replayIntegration({ maskAllText: true, blockAllMedia: true });
```

Pass your SDK functions instead of `dsn` in `src/consent-scripts.ts`:

```ts
import { getClient, init, setUser } from '@sentry/browser';

sentry({
	getClient,
	init,
	setUser,
	initOptions: {
		dsn: 'https://your-key@o0.ingest.sentry.io/0',
		replaysSessionSampleRate: 0.1,
		replaysOnErrorSampleRate: 1,
	},
	replay: {
		load: () => import('./sentry-replay').then((m) => m.createReplay()),
	},
});
```

Passing `init` protects startup captures. Use named imports from one Sentry package so Next.js and Vite split Replay; esbuild, Bun, and `import * as Sentry` keep it in the main bundle.

If your app calls `Sentry.init` independently, disable collection and strip users at startup, omitting `queues` on SDK `10.67`:

```ts
maxBreadcrumbs: 0,
dataCollection: {
	userInfo: false,
	cookies: false,
	httpHeaders: { request: false, response: false },
	httpBodies: [],
	urlQueryParams: false,
	graphQL: { document: false, variables: false },
	genAI: { inputs: false, outputs: false },
	databaseQueryData: false,
	queues: false,
	stackFrameVariables: false,
	frameContextLines: 0,
},
beforeSend(event) {
	delete event.user;
	delete event.request;
	return event;
},
```

Check Inth permission in `beforeSend` to restore event users after consent.

### Options

| Option            | Default             | Behavior                                                                                                |
| ----------------- | ------------------- | ------------------------------------------------------------------------------------------------------- |
| `dsn`             | Required for CDN    | Project DSN. Blank values log an error and load nothing.                                                |
| `initOptions`     | `{}`                | Passed to `Sentry.init` with Inth's consent integration first.                                          |
| `version`         | `'11.4.0'`          | Exact Sentry CDN release version.                                                                       |
| `tracing`         | `true` when sampled | Loads tracing bundle and adds `browserTracingIntegration()`.                                            |
| `replay`          | CDN when sampled    | CDN: `{ category, options }` or `false`. SDK: `{ category, load }`.                                     |
| `getClient`       | Required for SDK    | Your SDK's `getClient`.                                                                                 |
| `setUser`         | None                | Called with `null` when user data is denied. Required with `pii.user`.                                  |
| `init`            | None                | Called once when `loadMode` allows. Required for SDK `'after-consent'`.                                 |
| `replay.load`     | None                | Returns a new `replayIntegration()` on first grant.                                                     |
| `loadMode`        | `'always'`          | `'always'` runs errors pre-consent; `'after-consent'` gates everything on `analytics`.                  |
| `replay.category` | `'analytics'`       | Consent condition for Replay; requires `pii.category` too.                                              |
| `pii.category`    | `'analytics'`       | Condition for `dataCollection` and user data; `'necessary'` allows it while vendor `sentry` is enabled. |
| `pii.user`        | None                | Returns the user object for `setUser` once allowed.                                                     |
| `onError`         | Active client       | Receives CDN and Replay lifecycle errors.                                                               |

Replay's category registers only with SDK `replay.load` or a positive CDN sample rate.

### Loading, revocation, and CSP

Replay requires both `replay.category` and `pii.category` because recordings capture URL queries and fragments. Keep Replay out of `Sentry.init` so `replaysOnErrorSampleRate` cannot buffer early. On denial or final removal, Inth calls `stop({ flush: false })`, discards queued uploads, and blocks restarts. While PII is denied, Inth disables `dataCollection` and IP inference and strips users, feedback contacts, session visitor IDs, request data, and URL queries or fragments. Tracing is not gated; keep sensitive data out of messages, tags, extras, attachments, and paths.

The vendor slug is `sentry`; disabling it denies Replay, PII, and `'after-consent'` errors. See [vendor consent](./overview.md#vendor-switches-and-cookie-cleanup). Keep callbacks stable; all active configs on one client must allow each feature, changed CDN options reinit the client while reusing Replay, and an app-initiated `Sentry.close()` stays closed.

Allow `worker-src blob:`, your ingest URL in `connect-src`, and `https://browser.sentry-cdn.com` in `script-src` for CDN mode. Provider or loader `nonce` applies to both bundles.

### Verify Sentry

In a private window with an opt-in policy and `replaysSessionSampleRate: 1`, filter Network by `sentry`:

1. Load the page. `bundle.min.js` loads and errors omit `user`, with no Replay requests. In `'after-consent'` mode, nothing loads.
2. Allow `analytics`. Replay loads without a reload and sends `replay_recording` requests.
3. Withdraw `analytics`. Inth reloads the page and no replay requests follow.

See [verify consent](https://inth.com/docs/sdk/guides/verify-consent).

## Mobile

The bundled Sentry Replay helper in `InthApple`, `inth-android`, and `@inth/react-native/integrations` starts manual Session Replay when its category, `analytics` by default, is allowed and stops it when pending or denied. Your app installs Sentry and owns crash reporting, profiling, and user data.

Complete the [Swift](../frameworks/swift/quickstart.md), [Android](https://inth.com/docs/sdk/android/quickstart), or [React Native](https://inth.com/docs/sdk/react-native/quickstart) quickstart and add your replay category to your native config and Inth policy. See mobile availability for [Swift](../frameworks/swift/availability.md), [Android](https://inth.com/docs/sdk/android/availability), or [React Native](https://inth.com/docs/sdk/react-native/availability). Checked versions are Sentry Cocoa `9.32.0`, Android `8.62.0`, and React Native `8.33.0`. Android Replay requires API 26+, while Inth supports API 24+. Set session and error replay sample rates to `0` before initializing Sentry, including native init before JavaScript, and keep default masking until tested.

### Connect Swift

```swift title="SentryReplayOwner.swift"
import InthApple
import InthCore

final class SentryReplayOwner {
    private let consent: SentryReplayIntegration

    init(
        core: ConsentCore,
        start: @escaping @Sendable () -> Void,
        stop: @escaping @Sendable () -> Void
    ) {
        consent = SentryReplayIntegration(core: core, start: start, stop: stop)
    }

    func stop() { consent.cancel() }
    func syncAfterReset() { consent.sync() }
}
```

Set `sessionSampleRate = 0` and `onErrorSampleRate = 0`, then retain the owner on your app's service owner and call `stop()` on teardown:

```swift
import Sentry

let replayOwner = SentryReplayOwner(
    core: core,
    start: { SentrySDK.replay.start() },
    stop: { SentrySDK.replay.stop() }
)
```

### Connect Android

```kotlin title="SentryReplayConsent.kt"
package com.inth.demo

import com.inth.android.integrations.SentryReplayIntegration
import com.inth.core.Inth

// Retain the returned helper beside the initialized Sentry SDK in the app owner.
// Set Sentry's sessionSampleRate and onErrorSampleRate to 0.0 before setup.
fun connectAppSentryReplay(
	start: () -> Unit,
	stop: () -> Unit,
	onError: (Exception) -> Unit,
): SentryReplayIntegration {
	return SentryReplayIntegration(
		core = checkNotNull(Inth.current) { "Install Inth before connecting replay" },
		start = start, // { Sentry.replay().start() }
		stop = stop, // { Sentry.replay().stop() }
		onError = onError,
	)
}
// Call helper.sync() after Sentry has started a new session or reinitialized.
// Zero sampling keeps replay off until this reapplies the native decision.
// Call helper.close() only when tearing down the app-owned integration.
```

Set `sessionSampleRate = 0.0` and `onErrorSampleRate = 0.0`, connect on your app or service owner, keep `onError` non-throwing, and call `close()` on teardown:

```kotlin
import io.sentry.Sentry

val replayConsent = connectAppSentryReplay(
	start = { Sentry.replay().start() },
	stop = { Sentry.replay().stop() },
	onError = ::reportReplayError,
)
```

### Connect React Native or Expo

Set `replaysSessionSampleRate: 0` and `replaysOnErrorSampleRate: 0`, follow [Sentry's manual control guide](https://docs.sentry.io/platforms/react-native/session-replay/#manual-control), and keep `avoidForegroundResumeHang` disabled. Expo requires a custom native build, not Expo Go.

```ts title="sentry-replay-consent.ts"
import { connectSentryReplay } from '@inth/react-native/integrations';
import type {
	ConsentIntegration,
	SentryReplayClient,
} from '@inth/react-native/integrations';

export const connectAppSentryReplay = (
	replay: SentryReplayClient,
	onError: (error: unknown) => void
): ConsentIntegration => connectSentryReplay(replay, { onError });
```

Connect after Sentry initializes and retain the handle for the app lifetime:

```ts
import * as Sentry from '@sentry/react-native';

const replay = Sentry.getReplay();
if (!replay) {
	throw new Error('Configure Sentry Session Replay before connecting Inth.');
}
const replayConsent = connectAppSentryReplay(replay, reportReplayError);
await replayConsent.ready;
```

### Reset, teardown, and verify

Call `syncAfterReset()` on Swift, `sync()` on Android, or `await replayConsent.sync()` on React Native after a vendor reset or new Sentry session. Call `stop()`, `close()`, or `disconnect()` only for final teardown. Stopping can still send a final segment and does not flush, delete historical recordings, or change crash reporting.

With both sample rates at `0`, verify pending and rejected launches buffer nothing, grant starts capture, withdrawal stops new capture, and masking works on sensitive screens. Complete mobile verification for [Swift](../frameworks/swift/verify.md), [Android](https://inth.com/docs/sdk/android/verify), or [React Native](https://inth.com/docs/sdk/react-native/verify).
