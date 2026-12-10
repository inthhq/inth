---
title: Integrations
description: Connect Inth to web and mobile analytics, tag managers, ad pixels,
  chat widgets and embeds.
seoTitle: Cookie consent integrations for analytics and ads | Inth
seoDescription: Gate analytics, ad pixels, chat widgets and embeds with Inth
  helpers for Google Tag Manager, Meta Pixel, PostHog, Segment and more.
group: integrations
---

Gate third-party scripts, embeds, and native SDKs with Inth consent permissions. Web helpers live in `@inth/integrations`; [mobile SDK helpers](#mobile-sdks) ship inside `InthApple`, `inth-android`, and `@inth/react-native`. To serve Google ads or use Google Consent Mode, start with [Google requirements](https://inth.com/docs/sdk/integrations/google-requirements).

## Install web helpers

Complete your [framework quickstart](https://inth.com/docs/sdk/frameworks) first, then install `@inth/integrations` alongside your framework package such as `@inth/react` or `@inth/nextjs`:

| Package manager | Command                          |
| :-------------- | :------------------------------- |
| npm             | `npm install @inth/integrations` |
| pnpm            | `pnpm add @inth/integrations`    |
| yarn            | `yarn add @inth/integrations`    |
| bun             | `bun add @inth/integrations`     |

Each helper returns a script configuration that you pass to your existing Inth provider. Importing a helper loads nothing on its own. Remove the vendor's standalone snippet, tracking pixel, framework plugin, or tag manager entry so Inth is the only loader. For framework plugins, see [migrate from `@next/third-parties`](https://inth.com/docs/sdk/next/scripts#migrate-from-nextthird-parties), [migrate from `@nuxt/scripts`](https://inth.com/docs/sdk/nuxt/scripts#migrate-from-nuxtscripts), and [migrate from `nuxt-gtag`](https://inth.com/docs/sdk/nuxt/scripts#migrate-from-nuxt-gtag).

Most helpers wait for their category to be allowed. Helpers that support a vendor consent API can load immediately and pass the current permission signal.

## Embeds

Embeds do not need `@inth/integrations`. Each guide covers all supported web frameworks.

| Integration                                                       | Implementation             | Loading behavior          |
| ----------------------------------------------------------------- | -------------------------- | ------------------------- |
| [Google Maps](https://inth.com/docs/sdk/integrations/google-maps) | Consent-gated map iframe   | Mounts only while allowed |
| [YouTube](https://inth.com/docs/sdk/integrations/youtube)         | Consent-gated video iframe | Mounts only while allowed |

## Tag managers

| Integration                                                                     | Helper             | Category                                           | Loading behavior                                                             |
| ------------------------------------------------------------------------------- | ------------------ | -------------------------------------------------- | ---------------------------------------------------------------------------- |
| [Cloudflare Zaraz](https://inth.com/docs/sdk/integrations/cloudflare-zaraz)     | `cloudflareZaraz`  | `necessary`                                        | Always runs; syncs purposes to Zaraz                                         |
| [Google Tag Manager](https://inth.com/docs/sdk/integrations/google-tag-manager) | `googleTagManager` | `necessary`; `analytics` or `marketing` when gated | Always loads with Consent Mode by default; `loadMode: 'after-consent'` waits |

## Analytics

| Integration                                                                                 | Helper                                  | Category                        | Loading behavior                                                                     |
| ------------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------ |
| [Oracle Eloqua](https://inth.com/docs/sdk/integrations/oracle-eloqua)                       | `eloquaTracking`                        | `marketing`                     | Waits for permission                                                                 |
| [FullStory](https://inth.com/docs/sdk/integrations/fullstory)                               | `fullStory`                             | `analytics`                     | Waits for permission                                                                 |
| [Lucky Orange](https://inth.com/docs/sdk/integrations/lucky-orange)                         | `luckyOrange`                           | `analytics`                     | Waits for permission                                                                 |
| [Google Tag](https://inth.com/docs/sdk/integrations/google-tag)                             | `gtag`                                  | `analytics` or `marketing`      | Always loads with Consent Mode by default; `loadMode: 'after-consent'` waits         |
| [Gainsight PX](https://inth.com/docs/sdk/integrations/gainsight-px)                         | `gainsightPx`                           | `analytics`                     | Waits for permission                                                                 |
| [Pendo](https://inth.com/docs/sdk/integrations/pendo)                                       | `pendo`                                 | `analytics`                     | Waits for permission; pauses and resumes events                                      |
| [Ahrefs Analytics](https://inth.com/docs/sdk/integrations/ahrefs-analytics)                 | `ahrefsAnalytics`                       | `analytics`                     | Waits for permission                                                                 |
| [Adobe Analytics](https://inth.com/docs/sdk/integrations/adobe-analytics)                   | `adobeAnalytics`                        | `analytics`                     | Waits for permission                                                                 |
| [Amplitude](./amplitude.md)                                                                 | `amplitude`                             | `analytics`                     | Waits for permission; opts out on revocation                                         |
| [Cloudflare Web Analytics](https://inth.com/docs/sdk/integrations/cloudflare-web-analytics) | `cloudflareWebAnalytics`                | `analytics`                     | Waits for permission                                                                 |
| [HubSpot](https://inth.com/docs/sdk/integrations/hubspot)                                   | `hubspot`                               | `marketing`                     | Waits for permission                                                                 |
| [RB2B](https://inth.com/docs/sdk/integrations/rb2b)                                         | `rb2b`                                  | `marketing`                     | Waits for permission                                                                 |
| [Clay](https://inth.com/docs/sdk/integrations/clay)                                         | `clay`                                  | `marketing`                     | Waits for permission                                                                 |
| [Clearbit](https://inth.com/docs/sdk/integrations/clearbit)                                 | `clearbit`                              | `marketing`                     | Waits for permission                                                                 |
| [Default](https://inth.com/docs/sdk/integrations/default-com)                               | `defaultComPixel`, `defaultComFormsSdk` | `analytics` or `functionality`  | Pixel waits by default with optional `loadMode: 'always'`; Forms SDK always waits    |
| [Microsoft Clarity](https://inth.com/docs/sdk/integrations/microsoft-clarity)               | `clarity`                               | `analytics`                     | Waits initially; signals storage consent                                             |
| [Databuddy](https://inth.com/docs/sdk/integrations/databuddy)                               | `databuddy`                             | `analytics`                     | Waits by default; disables on revocation                                             |
| [Fathom Analytics](https://inth.com/docs/sdk/integrations/fathom-analytics)                 | `fathomAnalytics`                       | `analytics`                     | Waits for permission                                                                 |
| [Heap](https://inth.com/docs/sdk/integrations/heap)                                         | `heap`                                  | `analytics`                     | Waits for permission                                                                 |
| [Matomo Analytics](https://inth.com/docs/sdk/integrations/matomo-analytics)                 | `matomoAnalytics`                       | `analytics`                     | Waits by default; optional consent mode                                              |
| [Mixpanel](./mixpanel-analytics.md)                                                         | `mixpanelAnalytics`                     | `analytics`                     | Always loads; calls opt-in and opt-out APIs                                          |
| [OneDollarStats](https://inth.com/docs/sdk/integrations/one-dollar-stats)                   | `oneDollarStats`                        | `analytics`                     | Waits for permission                                                                 |
| [Hotjar](https://inth.com/docs/sdk/integrations/hotjar)                                     | `hotjar`                                | `analytics`                     | Waits for permission                                                                 |
| [Hightouch](https://inth.com/docs/sdk/integrations/hightouch)                               | `hightouch`                             | `analytics`                     | Waits for permission                                                                 |
| [LogRocket](https://inth.com/docs/sdk/integrations/logrocket)                               | `logRocket`                             | `analytics`                     | Waits for permission                                                                 |
| [Plausible Analytics](https://inth.com/docs/sdk/integrations/plausible-analytics)           | `plausibleAnalytics`                    | `analytics`                     | Waits for permission                                                                 |
| [PostHog](./posthog.md)                                                                     | `posthog`                               | `analytics`                     | Always loads and signals opt-in/out by default; supports `loadMode: 'after-consent'` |
| [Promptwatch](https://inth.com/docs/sdk/integrations/promptwatch)                           | `promptwatch`                           | `analytics`                     | Waits for permission                                                                 |
| [Revnu](https://inth.com/docs/sdk/integrations/revnu)                                       | `revnu`                                 | `analytics`                     | Waits for permission; clears Revnu cookies on revocation                             |
| [Pirsch](https://inth.com/docs/sdk/integrations/pirsch)                                     | `pirsch`                                | `analytics`                     | Waits for permission                                                                 |
| [RudderStack](./rudderstack.md)                                                             | `rudderstack`                           | `analytics`                     | Waits by default; optional destination consent mode                                  |
| [Segment](./segment.md)                                                                     | `segment`                               | `analytics`                     | Waits for permission                                                                 |
| [Sentry](./sentry.md)                                                                       | `sentry`                                | `necessary`; Replay `analytics` | Always loads by default; gates Replay on permission                                  |
| [Rybbit Analytics](https://inth.com/docs/sdk/integrations/rybbit-analytics)                 | `rybbitAnalytics`                       | `analytics`                     | Waits for permission                                                                 |
| [Statable](https://inth.com/docs/sdk/integrations/statable-analytics)                       | `statableAnalytics`                     | `analytics`                     | Waits for permission                                                                 |
| [Umami Analytics](https://inth.com/docs/sdk/integrations/umami-analytics)                   | `umamiAnalytics`                        | `analytics`                     | Waits for permission                                                                 |
| [Vercel Analytics](https://inth.com/docs/sdk/integrations/vercel-analytics)                 | `vercelAnalytics`                       | `analytics`                     | Waits for permission                                                                 |
| [Vercel Speed Insights](https://inth.com/docs/sdk/integrations/vercel-speed-insights)       | `vercelSpeedInsights`                   | `analytics`                     | Waits for permission; drops reports on revocation                                    |

## Experimentation and personalization

| Integration                                                                         | Helper          | Category     | Loading behavior     |
| ----------------------------------------------------------------------------------- | --------------- | ------------ | -------------------- |
| [Adobe Target](https://inth.com/docs/sdk/integrations/adobe-target)                 | `adobeTarget`   | `experience` | Waits for permission |
| [Appcues](https://inth.com/docs/sdk/integrations/appcues)                           | `appcues`       | `experience` | Waits for permission |
| [Dynamic Yield](https://inth.com/docs/sdk/integrations/dynamic-yield)               | `dynamicYield`  | `experience` | Waits for permission |
| [Optimizely Web Experimentation](https://inth.com/docs/sdk/integrations/optimizely) | `optimizelyWeb` | `experience` | Waits for permission |
| [Wisepops](https://inth.com/docs/sdk/integrations/wisepops)                         | `wisepops`      | `marketing`  | Waits for permission |

## Chat and support

| Integration                                                         | Helper          | Category        | Loading behavior     |
| ------------------------------------------------------------------- | --------------- | --------------- | -------------------- |
| [Ada](https://inth.com/docs/sdk/integrations/ada)                   | `ada`           | `functionality` | Waits for permission |
| [Crisp](https://inth.com/docs/sdk/integrations/crisp)               | `crisp`         | `functionality` | Waits for permission |
| [Front Chat](https://inth.com/docs/sdk/integrations/front-chat)     | `frontChat`     | `functionality` | Waits for permission |
| [Gorgias Chat](https://inth.com/docs/sdk/integrations/gorgias)      | `gorgiasChat`   | `functionality` | Waits for permission |
| [Intercom](https://inth.com/docs/sdk/integrations/intercom)         | `intercom`      | `functionality` | Waits for permission |
| [Zendesk Messaging](https://inth.com/docs/sdk/integrations/zendesk) | `zendeskWidget` | `functionality` | Waits for permission |

## Email and SMS

| Integration                                                                               | Helper                   | Category                 | Loading behavior                                           |
| ----------------------------------------------------------------------------------------- | ------------------------ | ------------------------ | ---------------------------------------------------------- |
| [ActiveCampaign](https://inth.com/docs/sdk/integrations/activecampaign)                   | `activeCampaignTracking` | `marketing`              | Waits for permission                                       |
| [Attentive](https://inth.com/docs/sdk/integrations/attentive)                             | `attentiveTag`           | `marketing`              | Waits for permission                                       |
| [Customer.io](https://inth.com/docs/sdk/integrations/customer-io)                         | `customerIo`             | `marketing`              | Waits for permission                                       |
| [Insider](https://inth.com/docs/sdk/integrations/insider)                                 | `insiderTag`             | `marketing`              | Waits for permission                                       |
| [Klaviyo](https://inth.com/docs/sdk/integrations/klaviyo)                                 | `klaviyo`                | `marketing`, `analytics` | Waits for both; optional forms-only mode needs `marketing` |
| [Marketo Munchkin](https://inth.com/docs/sdk/integrations/marketo)                        | `marketoMunchkin`        | `marketing`              | Waits for permission                                       |
| [Salesforce Account Engagement](https://inth.com/docs/sdk/integrations/salesforce-pardot) | `pardotTracking`         | `marketing`              | Waits for permission                                       |

## Ads and pixels

| Integration                                                                      | Helper              | Category    | Loading behavior                                  |
| -------------------------------------------------------------------------------- | ------------------- | ----------- | ------------------------------------------------- |
| [The Trade Desk](https://inth.com/docs/sdk/integrations/the-trade-desk)          | `theTradeDeskPixel` | `marketing` | Waits for permission                              |
| [LiveIntent](https://inth.com/docs/sdk/integrations/liveintent)                  | `liveIntentTag`     | `marketing` | Waits for permission                              |
| [AdRoll](https://inth.com/docs/sdk/integrations/adroll)                          | `adrollPixel`       | `marketing` | Waits for permission                              |
| [Vector](https://inth.com/docs/sdk/integrations/vector)                          | `vector`            | `marketing` | Waits for permission                              |
| [Meta Pixel](https://inth.com/docs/sdk/integrations/meta-pixel)                  | `metaPixel`         | `marketing` | Waits initially; signals consent on change        |
| [Amazon Ads](https://inth.com/docs/sdk/integrations/amazon-ads)                  | `amazonAdsTag`      | `marketing` | Waits initially; signals ACS consent when enabled |
| [OpenAI Pixel](https://inth.com/docs/sdk/integrations/openai-pixel)              | `openaiPixel`       | `marketing` | Waits initially; signals consent on change        |
| [Pinterest Tag](https://inth.com/docs/sdk/integrations/pinterest-tag)            | `pinterestTag`      | `marketing` | Waits initially; signals consent on change        |
| [Reddit Pixel](https://inth.com/docs/sdk/integrations/reddit-pixel)              | `redditPixel`       | `marketing` | Waits initially; toggles first-party cookies      |
| [TikTok Pixel](https://inth.com/docs/sdk/integrations/tiktok-pixel)              | `tiktokPixel`       | `marketing` | Waits initially; signals consent on change        |
| [LinkedIn Insight Tag](https://inth.com/docs/sdk/integrations/linkedin-insights) | `linkedinInsights`  | `marketing` | Waits for permission                              |
| [Microsoft UET](https://inth.com/docs/sdk/integrations/microsoft-uet)            | `microsoftUet`      | `marketing` | Always loads; signals ad storage consent          |
| [Snapchat Pixel](https://inth.com/docs/sdk/integrations/snapchat-pixel)          | `snapchatPixel`     | `marketing` | Waits for permission                              |
| [X Pixel](https://inth.com/docs/sdk/integrations/x-pixel)                        | `xPixel`            | `marketing` | Waits for permission                              |

## Commerce

| Integration                                               | Helper                         | Category                                  | Loading behavior                                             |
| --------------------------------------------------------- | ------------------------------ | ----------------------------------------- | ------------------------------------------------------------ |
| [Shopify](https://inth.com/docs/sdk/integrations/shopify) | `createShopifyCustomerPrivacy` | `analytics`, `marketing`, `functionality` | Loads nothing; syncs choices to Shopify Customer Privacy API |

## Vendor switches and cookie cleanup

Every helper declares a `vendor` slug, name, and privacy policy URL. Once you enable vendor switches, visitors can turn off individual vendors inside an allowed category. Inth blocks disabled vendors, or sends a denied signal to always-loaded helpers like Google Tag Manager, Microsoft UET, and Mixpanel. Declare a vendor with the same slug to override its name or links.

When a visitor withdraws a category, Inth reloads the page to stop running scripts. Gating does not delete cookies already set; configure `clearOnRevocation` to remove them.

| Framework      | Vendor consent                                                            | Clear on revocation                                                                 |
| -------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Next.js        | [Vendor consent](https://inth.com/docs/sdk/next/vendor-consent)           | [Clear on revocation](https://inth.com/docs/sdk/next/clear-on-revocation)           |
| TanStack Start | [Vendor consent](https://inth.com/docs/sdk/tanstack-start/vendor-consent) | [Clear on revocation](https://inth.com/docs/sdk/tanstack-start/clear-on-revocation) |
| React          | [Vendor consent](https://inth.com/docs/sdk/react/vendor-consent)          | [Clear on revocation](https://inth.com/docs/sdk/react/clear-on-revocation)          |
| Nuxt           | [Vendor consent](https://inth.com/docs/sdk/nuxt/vendor-consent)           | [Clear on revocation](https://inth.com/docs/sdk/nuxt/clear-on-revocation)           |
| Vue            | [Vendor consent](https://inth.com/docs/sdk/vue/vendor-consent)            | [Clear on revocation](https://inth.com/docs/sdk/vue/clear-on-revocation)            |
| Astro          | [Vendor consent](https://inth.com/docs/sdk/astro/vendor-consent)          | [Clear on revocation](https://inth.com/docs/sdk/astro/clear-on-revocation)          |
| Svelte         | [Vendor consent](https://inth.com/docs/sdk/svelte/vendor-consent)         | [Clear on revocation](https://inth.com/docs/sdk/svelte/clear-on-revocation)         |
| SvelteKit      | [Vendor consent](https://inth.com/docs/sdk/sveltekit/vendor-consent)      | [Clear on revocation](https://inth.com/docs/sdk/sveltekit/clear-on-revocation)      |
| Angular        | [Vendor consent](https://inth.com/docs/sdk/angular/vendor-consent)        | [Clear on revocation](https://inth.com/docs/sdk/angular/clear-on-revocation)        |
| HTML           | [Vendor consent](https://inth.com/docs/sdk/html/vendor-consent)           | [Clear on revocation](https://inth.com/docs/sdk/html/clear-on-revocation)           |
| JavaScript     | [Vendor consent](https://inth.com/docs/sdk/javascript/vendor-consent)     | [Clear on revocation](https://inth.com/docs/sdk/javascript/clear-on-revocation)     |

## Send events only to allowed integrations

The event dispatcher sends a single named event to every allowed, registered integration that supports events, dropping calls when `analytics` is denied. One vendor error does not block other vendors.

| Framework                      | Dispatcher API                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------ |
| React, Next.js, TanStack Start | `useEventDispatcher()` from `@inth/react`, `@inth/nextjs`, or `@inth/tanstack-start` |
| Vue, Nuxt                      | `useEventDispatcher()` from `@inth/vue/vue-plugin`, auto-imported in Nuxt            |
| Svelte, SvelteKit              | `getEventDispatcher()` from `@inth/svelte` inside `InthProvider`                     |
| Angular                        | `injectEventDispatcher()` from `@inth/angular/consent-gate`                          |
| Astro                          | `getEventDispatcher()` from `@inth/astro/client`                                     |
| JavaScript                     | `getEventDispatcher(runtime)` from `@inth/sdk`                                       |

```tsx
import { useEventDispatcher } from '@inth/react';
import { useEffect } from 'react';

export const DocsSearch = ({ path }: { path: string }) => {
	const events = useEventDispatcher({ pageviews: ['posthog'] });
	useEffect(() => {
		events.pageview(path);
	}, [events, path]);
	return (
		<button onClick={() => events.track('docs_search', { resultCount: 4 })}>
			Search
		</button>
	);
};
```

`track` dispatches to Google Tag Manager, Google Tag, PostHog, Mixpanel, Segment, Hightouch, Heap, Amplitude, LogRocket, Adobe Analytics, Databuddy, Plausible, Fathom, Pirsch, Microsoft Clarity, Hotjar, Vercel Analytics, OneDollarStats, Umami, Rybbit, RudderStack, and Matomo. `pageview` sends SPA navigation events to the integrations listed in `pageviews`: PostHog, Segment, or Hightouch. Call it from your router navigation hook; repeated paths and hash-only changes are skipped automatically.

Outside a provider, create one long-lived dispatcher with `createEventDispatcher` from `@inth/integrations/events`, passing `scripts` and a `getSnapshot` callback.

For a vendor without a helper or an SDK your app already loads, see [custom integrations](https://inth.com/docs/sdk/integrations/building-integrations). Test every setup with the [consent verification guide](https://inth.com/docs/sdk/guides/verify-consent).

## Resolve integrations on a server

`@inth/integrations/remote` turns an integration key and a few options into a `ResolvedManifest`, plain JSON that the SDK runs as a script. The Inth server uses it to load integrations a project adds without a code change on the site. The module runs without a DOM.

```ts
import {
	remoteIntegrations,
	validateRemoteOptions,
} from '@inth/integrations/remote';

const result = validateRemoteOptions('googleTagManager', {
	id: 'GTM-ABC1234',
	loadMode: 'after-consent',
});
if (!result.ok) {
	throw new Error(result.issues.join('\n'));
}

const manifest = remoteIntegrations.googleTagManager?.resolveRemote(
	result.options
);
```

| Key                      | Integration                    | Options                                                                                                                                                                                                                                                           |
| ------------------------ | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `eloquaTracking`         | Oracle Eloqua                  | `firstPartyCookieDomain`: hostname such as `tracking.example.com`; `siteId` (required): ID such as `1973398186`                                                                                                                                                   |
| `activeCampaignTracking` | ActiveCampaign                 | `accountId` (required): ID such as `123456`                                                                                                                                                                                                                       |
| `gainsightPx`            | Gainsight PX                   | `productKey` (required): ID such as `AP-PRODUCT-KEY-2`                                                                                                                                                                                                            |
| `fullStory`              | FullStory                      | `orgId` (required): ID such as `o-1A2B3C-na1`                                                                                                                                                                                                                     |
| `gorgiasChat`            | Gorgias Chat                   | `appKey` (required): ID such as `01J00000000000000000000000`; `version`: `3` or `2`, default `3`                                                                                                                                                                  |
| `zendeskWidget`          | Zendesk Messaging              | `key` (required): ID such as `0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d`                                                                                                                                                                                               |
| `pendo`                  | Pendo                          | `apiKey` (required): ID such as `0123abcd-4567-89ef-0123-456789abcdef`                                                                                                                                                                                            |
| `luckyOrange`            | Lucky Orange                   | `siteId` (required): ID such as `12345678`                                                                                                                                                                                                                        |
| `optimizelyWeb`          | Optimizely Web Experimentation | `projectId` (required): ID such as `12345678`                                                                                                                                                                                                                     |
| `appcues`                | Appcues                        | `accountId` (required): ID such as `12345`; `region`: `us` or `eu`, default `us`                                                                                                                                                                                  |
| `wisepops`               | Wisepops                       | `siteId` (required): ID such as `abc123def456`                                                                                                                                                                                                                    |
| `marketoMunchkin`        | Marketo Munchkin               | `munchkinId` (required): ID such as `123-ABC-456`                                                                                                                                                                                                                 |
| `pardotTracking`         | Salesforce Account Engagement  | `mode`: `consent` or `classic`, default `consent`; `piAId` (required): ID such as `123456`; `piCId` (required): ID such as `654321`; `piDomain` (required): hostname such as `go.example.com`                                                                     |
| `attentiveTag`           | Attentive                      | `siteSlug` (required): ID such as `acmestore`                                                                                                                                                                                                                     |
| `customerIo`             | Customer.io                    | `region`: `us` or `eu`, default `us`; `writeKey` (required): ID such as `a1b2c3d4e5f6a7b8c9d0`                                                                                                                                                                    |
| `insiderTag`             | Insider One                    | `partnerId` (required): ID such as `10001234`; `partnerName` (required): ID such as `acmestore`                                                                                                                                                                   |
| `googleTagManager`       | Google Tag Manager             | `id` (required): ID such as `GTM-ABC1234`; `loadMode`: `always` or `after-consent`, default `always`                                                                                                                                                              |
| `gtag`                   | Google Tag                     | `category`: `analytics`, `marketing` or `analytics-and-marketing`, default `analytics`; `id` (required): ID such as `G-ABC123XYZ`; `loadMode`: `always` or `after-consent`, default `always`                                                                      |
| `ahrefsAnalytics`        | Ahrefs Web Analytics           | `key` (required): ID such as `aBcD1234eFgH5678`                                                                                                                                                                                                                   |
| `adobeAnalytics`         | Adobe Analytics                | `async`: `true` or `false`, default `true`; `companyId` (required): ID such as `a7d65461e54e`; `environmentId` (required): ID such as `f3a2b1c0d9e8`; `propertyId` (required): ID such as `01d650ac6ffb`; `seedAdobeDataLayer`: `true` or `false`, default `true` |
| `amplitude`              | Amplitude                      | `apiKey` (required): ID such as `0123456789abcdef0123456789abcdef`                                                                                                                                                                                                |
| `cloudflareWebAnalytics` | Cloudflare Web Analytics       | `spa`: `true` or `false`, default `true`; `token` (required): ID such as `0123456789abcdef0123456789abcdef`                                                                                                                                                       |
| `clearbit`               | Clearbit                       | `publishableKey` (required): ID such as `pk_1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d`                                                                                                                                                                                     |
| `microsoft-clarity`      | Microsoft Clarity              | `id` (required): ID such as `abcdef1234`                                                                                                                                                                                                                          |
| `databuddy`              | Databuddy                      | `clientId` (required): ID such as `db_1234567890abcdef`; `loadMode`: `after-consent` or `always`, default `after-consent`; `version`: ID such as `2026-10-30.1`                                                                                                   |
| `fathomAnalytics`        | Fathom Analytics               | `auto`: `true` or `false`, default `true`; `canonical`: `true` or `false`, default `true`; `honorDnt`: `true` or `false`, default `false`; `site` (required): ID such as `ABCDEFGH`; `spa`: `off`, `auto`, `history` or `hash`, default `off`                     |
| `heap`                   | Heap                           | `envId` (required): ID such as `1234567890`                                                                                                                                                                                                                       |
| `mixpanelAnalytics`      | Mixpanel                       | `token` (required): ID such as `0123456789abcdef0123456789abcdef`                                                                                                                                                                                                 |
| `oneDollarStats`         | OneDollarStats                 |                                                                                                                                                                                                                                                                   |
| `hotjar`                 | Hotjar                         | `siteId` (required): ID such as `1234567`                                                                                                                                                                                                                         |
| `hightouch`              | Hightouch                      | `trackPageView`: `true` or `false`, default `true`; `writeKey` (required): ID such as `a1b2c3d4e5f6a7b8c9d0`                                                                                                                                                      |
| `rudderstack`            | RudderStack                    | `dataPlaneHost` (required): hostname such as `example.dataplane.rudderstack.com`; `trackPageView`: `true` or `false`, default `true`; `writeKey` (required): ID such as `2AbCdEfGhIjKlMnOpQrStUvWxYz`                                                             |
| `logRocket`              | LogRocket                      | `appId` (required): ID such as `abc123/my-app`                                                                                                                                                                                                                    |
| `matomoAnalytics`        | Matomo                         | `cloudId` (required): ID such as `example.matomo.cloud`; `disableCookies`: `true` or `false`, default `false`; `enableLinkTracking`: `true` or `false`, default `false`; `siteId`: ID such as `1`; `trackPageView`: `true` or `false`, default `true`             |
| `posthog`                | PostHog                        | `id` (required): ID such as `phc_abc123XYZ`; `loadMode`: `always` or `after-consent`, default `always`; `region`: `eu` or `us`, default `eu`                                                                                                                      |
| `promptwatch`            | Promptwatch                    | `projectId` (required): ID such as `a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d`                                                                                                                                                                                         |
| `revnu`                  | Revnu                          | `siteKey` (required): ID such as `rk_a1b2c3d4e5f6`                                                                                                                                                                                                                |
| `pirsch`                 | Pirsch Analytics               | `disablePageViews`: `true` or `false`, default `false`; `domain`: up to 20 IDs such as `rollup.example.com`; `extended`: `true` or `false`, default `false`; `identificationCode` (required): ID such as `abcdefghijklmnopqrstuvwxyz012345`                       |
| `segment`                | Segment                        | `trackPageView`: `true` or `false`, default `true`; `writeKey` (required): ID such as `AbCdEfGhIjKlMnOpQrStUvWxYz012345`                                                                                                                                          |
| `rybbitAnalytics`        | Rybbit                         | `siteId` (required): ID such as `123`                                                                                                                                                                                                                             |
| `plausibleAnalytics`     | Plausible Analytics            | `autoCapturePageviews`: `true` or `false`, default `true`; `hashBasedRouting`: `true` or `false`, default `false`; `scriptId` (required): ID such as `AbC123xYz`                                                                                                  |
| `statableAnalytics`      | Statable                       | `siteId` (required): ID such as `12345`                                                                                                                                                                                                                           |
| `umamiAnalytics`         | Umami                          | `autoTrack`: `true` or `false`, default `true`; `domains`: up to 20 IDs such as `example.com`; `websiteId` (required): ID such as `94db1cb1-74f4-4a40-ad6c-962362670409`                                                                                          |
| `vercelAnalytics`        | Vercel Web Analytics           | `debug`: `true` or `false`, default `false`; `disableAutoTrack`: `true` or `false`, default `false`; `dsn`: ID such as `prj_AbC123dEf456`                                                                                                                         |
| `vercelSpeedInsights`    | Vercel Speed Insights          | `debug`: `true` or `false`, default `false`; `dsn`: ID such as `prj_AbC123dEf456`; `sampleRate`: number, at least 0, at most 1                                                                                                                                    |
| `crisp`                  | Crisp                          | `cookieDomain`: ID such as `example.com`; `cookieExpiry`: integer, at least 1; `locale`: ID such as `en`; `safeMode`: `true` or `false`, default `false`; `websiteId` (required): ID such as `6a3c2f1e-8b4d-4c7a-9e5f-0d1b2c3a4e5f`                               |
| `frontChat`              | Front Chat                     | `chatId` (required): ID such as `0123456789abcdef0123456789abcdef`; `useDefaultLauncher`: `true` or `false`, default `true`                                                                                                                                       |
| `intercom`               | Intercom                       | `appId` (required): ID such as `abc12345`; `region`: `us`, `eu` or `au`, default `us`                                                                                                                                                                             |
| `klaviyo`                | Klaviyo                        | `mode`: `full` or `forms-only`, default `full`; `publicApiKey` (required): ID such as `AbC123`                                                                                                                                                                    |
| `metaPixel`              | Meta Pixel                     | `pixelId` (required): ID such as `123456789012345`                                                                                                                                                                                                                |
| `openaiPixel`            | OpenAI Pixel                   | `debug`: `true` or `false`, default `false`; `pixelId` (required): ID such as `px_abc123`                                                                                                                                                                         |
| `pinterestTag`           | Pinterest Tag                  | `tagId` (required): ID such as `2613654212508`; `trackPageVisit`: `true` or `false`, default `true`                                                                                                                                                               |
| `redditPixel`            | Reddit Pixel                   | `disableFirstPartyCookies`: `true` or `false`, default `false`; `pixelId` (required): ID such as `a2_abcdef123456`; `trackPageVisit`: `true` or `false`, default `true`                                                                                           |
| `tiktokPixel`            | TikTok Pixel                   | `pixelId` (required): ID such as `C4ABCDEF1234567890`                                                                                                                                                                                                             |
| `linkedinInsights`       | LinkedIn Insight Tag           | `id` (required): ID such as `1234567`                                                                                                                                                                                                                             |
| `microsoftUet`           | Microsoft Advertising          | `id` (required): ID such as `343003931`                                                                                                                                                                                                                           |
| `snapchatPixel`          | Snap Pixel                     | `pixelId` (required): ID such as `0b5d6a3e-2f1c-4e8a-9d7b-1a2b3c4d5e6f`; `trackPageView`: `true` or `false`, default `true`                                                                                                                                       |
| `xPixel`                 | X Pixel                        | `pixelId` (required): ID such as `o1a2b`                                                                                                                                                                                                                          |
| `defaultComPixel`        | Default                        | `publicKey` (required): ID such as `39af45d7-093f-4efe-a5d1-5bdb462fc4e0`                                                                                                                                                                                         |
| `amazonAdsTag`           | Amazon Ads                     | `region`: `NA` or `EU`, default `NA`; `tagId` (required): ID such as `00000000-0000-0000-0000-000000000000`; `trackPageView`: `true` or `false`, default `true`                                                                                                   |
| `hubspot`                | HubSpot                        | `category`: `marketing`, `analytics`, `analytics-and-marketing` or `functionality`, default `marketing`; `chat`: `true` or `false`, default `false`; `portalId` (required): ID such as `123456`; `region`: `none`, `na1`, `na2` or `eu1`, default `none`          |
| `theTradeDeskPixel`      | The Trade Desk                 | `advertiserId` (required): ID such as `abc1def`; `enableCookieSyncing`: `true` or `false`, default `true`; `pixelIds` (required): up to 20 IDs such as `xyz9uvw`                                                                                                  |
| `liveIntentTag`          | LiveIntent                     | `tagId` (required): ID such as `a-1234`                                                                                                                                                                                                                           |
| `adrollPixel`            | AdRoll                         | `advertiserId` (required): ID such as `ABCDEFGHIJ1234567890KL`; `pixelId` (required): ID such as `MNOPQRSTUV0987654321WX`                                                                                                                                         |
| `vector`                 | Vector                         | `pixelId` (required): ID such as `6a3c2f1e-8b4d-4c7a-9e5f-0d1b2c3a4e5f`                                                                                                                                                                                           |
| `rb2b`                   | RB2B                           | `accountKey` (required): ID such as `0D7P8HPGQ7O5`                                                                                                                                                                                                                |
| `clay`                   | Clay                           | `siteId` (required): ID such as `a1b2c3d4`                                                                                                                                                                                                                        |

Each entry's `options` is plain data, so a settings form can render from it. Every option has a `kind`, and every value is JSON:

| Kind       | Value                                                                                                                                                          |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`       | A string that matches `pattern`, such as `example`.                                                                                                            |
| `hostname` | A DNS name such as `go.example.com`: lowercase labels, with no scheme, port, path, credentials or IP address. Only for a tracker on the customer's own domain. |
| `enum`     | One of `values`. Missing takes `default`.                                                                                                                      |
| `boolean`  | `true` or `false`. Missing takes `default`.                                                                                                                    |
| `number`   | A finite number within `min` and `max`; with `integer`, no fraction.                                                                                           |
| `idList`   | Up to `maxItems` distinct strings, each matching `pattern`.                                                                                                    |
| `object`   | The declared `fields` only, each a scalar kind or one more object of scalars.                                                                                  |
| `map`      | Up to `maxEntries` keys matching `keyPattern`, each mapped to one of `values`.                                                                                 |

No kind takes a URL or a function, so script URL overrides, init options and callbacks stay npm-only. A string that looks like a URL fails in every kind.

* `validateRemoteOptions` rejects unknown keys at any depth, missing required values, wrong types, values outside a pattern, range or list, and URL-shaped strings, with one issue per problem. It fills in `enum` and `boolean` defaults. `resolveRemote` throws on options that fail validation and returns a new object on every call.
* A remote entry builds the same script as its npm helper called with the same options, including the helper's consent settings. Google Tag Manager still loads before a choice in the `necessary` category. With `loadMode: 'after-consent'` it waits until `analytics` or `marketing` is allowed, which an opt-out policy can allow before any choice.

A manifest that needs a manifest runtime above level 1 carries `requires`, the level it needs. Every manifest today is level 1 and carries no `requires`. The SDK sends its own level as the `manifestLevel` query parameter on `/v1/consent/init` and `/v1/consent/manifest`, and refuses a manifest whose `requires` is higher. On the server, call `manifestLevel(manifest)`, set `requires` to the result when it is above 1, and list an entry only for a request whose `manifestLevel` is at least that level. Read a request without `manifestLevel` as level 1.

Each vendor file exports its entry as `remote`, made with `defineRemote` from the resolver its npm helper calls, and `remoteIntegrations` collects them from the integrations registry. Integrations that run their own lifecycle code, such as HubSpot and Sentry, stay npm-only until the SDK can run them from a manifest.

The script tag loads these integrations by default; set `data-remote-scripts="false"` on it to turn that off. With npm, set `remoteScripts: true` in the options of your framework package, such as `<InthProvider options={{ remoteScripts: true }}>` in React, Next.js and TanStack Start, `app.use(inth, { remoteScripts: true })` in Vue, or the `inth` key of `nuxt.config.ts`. Svelte, Angular and Astro take it with their other options. The page then loads its consent engine at once instead of after the first paint, because only the engine's script loader runs these scripts. A script your site declares in code for the same integration wins over the one from the server. See [Script Registry](https://inth.com/docs/sdk/guides/script-registry) for full setup and verified registry copies (`experimentalScriptRegistry`).

## Mobile SDKs

Bundled mobile helpers ship in `InthApple`, `inth-android`, `@inth/react-native/integrations`, and `@inth/nitro-ui/integrations`. They add no vendor dependencies; install only the vendor SDKs your app uses.

| Service               | Mobile support                                                                                   | Guide                                                                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Firebase Analytics    | Bundled helper for Swift, Kotlin, RN/Expo; sends four Consent Mode v2 signals                    | [Firebase Analytics](./firebase-analytics.md)                                                                                                                       |
| Firebase Crashlytics  | Bundled collection helper for Swift, Kotlin, RN/Expo; separate from Firebase Analytics           | [Firebase Crashlytics](./firebase-crashlytics.md)                                                                                                                   |
| PostHog               | Automatic native setup and bundled capture-permission helper for Swift, Kotlin, RN/Expo          | [PostHog](./posthog.md#mobile), [EAS setup](./posthog.md#apps-set-up-with-the-eas-posthog-integration)                                                              |
| Expo Observe          | React hook toggling Observe upload; device recording continues                                   | [Expo Observe](https://inth.com/docs/sdk/integrations/expo-observe)                                                                                                 |
| Mixpanel              | Bundled tracking helper for Swift, Kotlin, RN/Expo                                               | [Mixpanel](./mixpanel-analytics.md#mobile)                                                                                                                          |
| Amplitude Analytics   | Bundled opt-out helper for Swift, Kotlin, RN/Expo                                                | [Amplitude](./amplitude.md#mobile)                                                                                                                                  |
| Datadog RUM           | Bundled helper mapping `ConsentDecision` 1:1 to `TrackingConsent`                                | [Datadog RUM](./datadog.md)                                                                                                                                         |
| Segment               | Bundled helper mapping Inth categories to `categoryPreferences` and optional `enabled`           | [Segment](./segment.md#mobile)                                                                                                                                      |
| RudderStack           | Bundled helper for `putOptOut` and destination consent ID maps                                   | [RudderStack](./rudderstack.md#mobile)                                                                                                                              |
| Sentry Session Replay | Bundled manual replay helper; crash reporting stays app-configured                               | [Sentry Replay](./sentry.md#mobile)                                                                                                                                 |
| AdMob                 | Bundled marketing helper for limited ads and RDP; EEA still needs a TC string                    | [AdMob](./admob.md)                                                                                                                                                 |
| AppLovin MAX          | Bundled helper for `setHasUserConsent` and `setDoNotSell` from marketing, opt-out, and GPP state | [AppLovin MAX](./applovin-max.md)                                                                                                                                   |
| AppsFlyer             | Bundled helper for start, stop, and DMA consent data                                             | [AppsFlyer](./appsflyer.md)                                                                                                                                         |
| Adjust                | Bundled helper for enable, disable, and Google DMA sharing                                       | [Adjust](./adjust.md)                                                                                                                                               |
| Meta App Events       | Bundled helper for auto events, advertiser ID, and Limited Data Use                              | [Meta App Events](./meta-app-events.md)                                                                                                                             |
| TikTok App Events     | Bundled helper for tracking enable/disable, advertiser tracking, and Limited Data Use            | [TikTok App Events](./tiktok-app-events.md)                                                                                                                         |
| Braze                 | Bundled helper for enable, disable, and DMA consent attributes                                   | [Braze](./braze.md)                                                                                                                                                 |
| OneSignal             | Bundled privacy consent helper (`setConsentRequired` / `setConsentGiven`)                        | [OneSignal](./onesignal.md)                                                                                                                                         |
| Branch                | Bundled helper for attribution level and DMA; deep links keep working                            | [Branch](./branch.md)                                                                                                                                               |
| Singular              | Bundled helper starting on first grant, then stop, resume, and data-sharing limits               | [Singular](./singular.md)                                                                                                                                           |
| RevenueCat            | Bundled attribution and device identifier helper; core purchases stay ungated                    | [RevenueCat](./revenuecat.md)                                                                                                                                       |
| Other analytics SDKs  | App-owned wiring with native subscriptions or React hooks                                        | [Native startup gates](https://inth.com/docs/sdk/react-native/native-behaviour)                                                                                     |
| IAB-aware ad SDKs     | Native TCF and Additional Consent signals plus vendor/purpose gates                              | Mobile IAB for [Swift](../frameworks/swift/iab.md), [Android](https://inth.com/docs/sdk/android/iab), or [React Native](https://inth.com/docs/sdk/react-native/iab) |
| Web pixels and tags   | Browser-only helpers; use the vendor's mobile SDK instead                                        | [Custom integrations](https://inth.com/docs/sdk/integrations/building-integrations)                                                                                 |

### Mobile integration rules

* **Install Inth first.** Complete your [Swift](../frameworks/swift/quickstart.md), [Android](https://inth.com/docs/sdk/android/quickstart), or [React Native](https://inth.com/docs/sdk/react-native/quickstart) quickstart and attach helpers to that engine.
* **Keep one app-lifetime connection.** Do not recreate helpers on re-render or close them on Activity rotation. Detach with `cancel()` in Swift, `close()` in Kotlin, or `disconnect()` in React Native, and call `sync()` after any vendor reset.
* **Guard native startup.** Firebase and PostHog persist earlier grants across launches. For zero pre-consent traffic, defer SDK init behind a [native startup gate](https://inth.com/docs/sdk/react-native/native-behaviour). React hooks cannot block an SDK that already started natively.
* **Keep platform signals separate.** Use the bundled Segment and RudderStack helpers for per-destination mobile consent mappings, not the web script helpers. IAB signals, ATT, and notification permissions stay separate from category consent.
* **Handle failures explicitly.** React Native requires `onError` and `await ready`; Kotlin requires a non-throwing error handler; Swift callbacks are synchronous and non-throwing. Call vendor APIs directly in callbacks so updates stay ordered, and retry failed disable calls.
* **Verify on a real build.** Check fresh install, saved grant, refusal, withdrawal, and reset with mobile verification for [Swift](../frameworks/swift/verify.md), [Android](https://inth.com/docs/sdk/android/verify), or [React Native](https://inth.com/docs/sdk/react-native/verify).
