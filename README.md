<p align="center">
  <a href="https://inth.com?utm_source=github&utm_medium=repo_homepage">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset=".github/assets/inth-readme-banner-dark.png">
      <img src=".github/assets/inth-readme-banner-light.png" alt="Inth: the privacy platform for websites and apps">
    </picture>
  </a>
</p>

<p align="center">Official privacy and consent SDKs and CLI for web, server, and mobile apps.</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@inth/sdk"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/npm/@inth/sdk.svg?variant=outline&size=xs&mode=dark"><img src="https://shieldcn.dev/npm/@inth/sdk.svg?variant=outline&size=xs&mode=light" alt="Latest NPM Version"></picture></a>
  <a href="https://github.com/inthhq/inth"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/inthhq/inth/stars.svg?variant=outline&size=xs&mode=dark"><img src="https://shieldcn.dev/github/inthhq/inth/stars.svg?variant=outline&size=xs&mode=light" alt="GitHub Stars"></picture></a>
  <a href="https://inth.com/discord"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/discord/1312171102268690493.svg?variant=outline&size=xs&mode=dark"><img src="https://shieldcn.dev/discord/1312171102268690493.svg?variant=outline&size=xs&mode=light" alt="Discord"></picture></a>
  <a href="LICENSE"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/License-Apache%202.0.svg?variant=outline&size=xs&mode=dark"><img src="https://shieldcn.dev/badge/License-Apache%202.0.svg?variant=outline&size=xs&mode=light" alt="License: Apache 2.0"></picture></a>
  <a href="https://inth.com?utm_source=github&utm_medium=repo_homepage"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/Made%20By-Inth-ffc803.svg?size=xs&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIGZpbGw9Im5vbmUiIHZpZXdCb3g9IjAgMCAzOTMgNDAwIj48cGF0aCBmaWxsPSIjMDAwIiBkPSJNMTgyLjY2MiAwdjM2Ljg5NWgtNTkuMDMxdjgyLjczM2g1OS4wMzF2MzYuODkzSDI3LjQ4MnYtMzYuODkzaDU5LjAzVjM2Ljg5NWgtNTkuMDNWMHpNMzIxLjk0MSA4OS44NVYwaDM1LjM1NXYxNTYuNTIxaC0yNS43MTNsLTg2LjEzNy05MC4zNjR2OTAuMzY0aC0zNS4zNTVWMGgyNi4zNTV6Ii8%2BPHBhdGggZmlsbD0iIzAwMCIgZmlsbC1ydWxlPSJldmVub2RkIiBkPSJNMzE4LjU3MSAxODUuNzE0aDc0LjI4NlY0MDBIMFYxODUuNzE0aDI3Mi44NTd2LTQ3LjE0M3ptLTI5MS4wOSAyOC45Njl2MzcuMTE4aDU4LjEzN3YxMTkuNjI4aDM2Ljg5NVYyNTEuODAxaDU4LjU4NHYtMzcuMTE4em0xODIuNjEuMjI0djE1Ni41MjJoMzYuODk0VjMxMy41OWg3My4zNDF2NTcuODM5aDM3LjExOFYyMTQuOTA3aC0zNy4xMTh2NjEuNzg4aC03My4zNDF2LTYxLjc4OHoiIGNsaXAtcnVsZT0iZXZlbm9kZCIvPjwvc3ZnPg%3D%3D&color=ffc803&labelTextColor=000000&valueColor=000000&mode=dark"><img src="https://shieldcn.dev/badge/Made%20By-Inth-ffc803.svg?size=xs&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIGZpbGw9Im5vbmUiIHZpZXdCb3g9IjAgMCAzOTMgNDAwIj48cGF0aCBmaWxsPSIjMDAwIiBkPSJNMTgyLjY2MiAwdjM2Ljg5NWgtNTkuMDMxdjgyLjczM2g1OS4wMzF2MzYuODkzSDI3LjQ4MnYtMzYuODkzaDU5LjAzVjM2Ljg5NWgtNTkuMDNWMHpNMzIxLjk0MSA4OS44NVYwaDM1LjM1NXYxNTYuNTIxaC0yNS43MTNsLTg2LjEzNy05MC4zNjR2OTAuMzY0aC0zNS4zNTVWMGgyNi4zNTV6Ii8%2BPHBhdGggZmlsbD0iIzAwMCIgZmlsbC1ydWxlPSJldmVub2RkIiBkPSJNMzE4LjU3MSAxODUuNzE0aDc0LjI4NlY0MDBIMFYxODUuNzE0aDI3Mi44NTd2LTQ3LjE0M3ptLTI5MS4wOSAyOC45Njl2MzcuMTE4aDU4LjEzN3YxMTkuNjI4aDM2Ljg5NVYyNTEuODAxaDU4LjU4NHYtMzcuMTE4em0xODIuNjEuMjI0djE1Ni41MjJoMzYuODk0VjMxMy41OWg3My4zNDF2NTcuODM5aDM3LjExOFYyMTQuOTA3aC0zNy4xMTh2NjEuNzg4aC03My4zNDF2LTYxLjc4OHoiIGNsaXAtcnVsZT0iZXZlbm9kZCIvPjwvc3ZnPg%3D%3D&color=ffc803&labelTextColor=000000&valueColor=000000&mode=light" alt="Made by Inth"></picture></a>
</p>

**[Docs](https://inth.com/docs)** · **[SDK quickstarts](https://inth.com/docs/sdk/concepts/choose-your-setup)** · **[Pricing](https://inth.com/pricing)** · **[Migrate from c15t](https://inth.com/docs/sdk/migrate-from-c15t)** · **[Discord](https://inth.com/discord)**

[Inth](https://inth.com?utm_source=github&utm_medium=repo_homepage) is a consent management and privacy change management platform. This repository holds Inth's Apache 2.0 consent SDKs and CLI: `@inth/*` packages for web frameworks, Node.js, and React Native, native SDKs for Swift and Android, and `@inth/cli`.

The SDKs connect to the hosted Inth platform, which stores consent records, serves regional policies, and includes Code Audit, Website Audit, and Inth Agent. Inth has a free plan; see [pricing](https://inth.com/pricing). For a self-hosted, open-source cookie banner, use [c15t](https://github.com/c15t/c15t), the community edition that Inth maintains.

## Why Inth

- **Consent lives in your code.** The banner ships in your bundle and renders with your app instead of loading from a third-party snippet after your page.
- **Server-resolved consent on SSR routes.** Next.js, Nuxt, Astro, TanStack Start, SvelteKit, and Angular resolve each visitor's policy on the server, with no browser round trip. In the Next.js App Router, await `resolveConsent()` to put the banner in the first HTML. Static exports and SPAs resolve it in the browser. See [choose your setup](https://inth.com/docs/sdk/concepts/choose-your-setup).
- **70+ vendor loaders built in.** `@inth/integrations` gates Google Tag Manager, GA4, Meta Pixel, PostHog, Segment, HubSpot, Klaviyo, Sentry, YouTube, Google Maps, and more.
- **Regional policies and standards.** Serve EU GDPR opt-in, US state opt-out (CCPA/CPRA), Google Consent Mode v2, managed IAB TCF 2.4 (registered CMP ID 490), IAB GPP, and Global Privacy Control from one setup.
- **Prebuilt UI or headless primitives.** Use the folding `ConsentBanner` and preference center with theme tokens and 53 languages, or build your own UI on headless hooks and composables.
- **Native mobile SDKs.** SwiftUI, UIKit, Kotlin with Jetpack Compose, and React Native share one native consent core. In React Native, native SDKs can check consent before JavaScript starts.

## Get started

Run the Inth CLI in your app directory:

```bash
npx @inth/cli init
```

`inth init` connects an Inth project or starts a temporary 72-hour sandbox with no sign-up, writes your project URL to `.env.local`, and launches your coding agent (or prints a prompt to paste) to wire up the SDK. Claim a temporary sandbox with `npx @inth/cli login` before production builds.

## Consent SDKs

### Web and server SDKs

| Package | Use it for | Quickstart |
| --- | --- | --- |
| [`@inth/nextjs`](packages/sdk/nextjs/README.md) | Next.js 15 and 16: server-resolved consent on App Router and Pages Router, plus browser-resolved static export | [Next.js](https://inth.com/docs/sdk/next/quickstart) |
| [`@inth/react`](packages/sdk/react/README.md) | React 18 and 19 folding `ConsentBanner`, preference center, and headless hooks | [React](https://inth.com/docs/sdk/react/quickstart) |
| [`@inth/tanstack-start`](packages/sdk/tanstack-start/README.md) | TanStack Start server functions, request middleware, and consent UI | [TanStack Start](https://inth.com/docs/sdk/tanstack-start/quickstart) |
| [`@inth/astro`](packages/sdk/astro/README.md) | Astro 5, 6, and 7 integration with zero-framework banner markup and SSR | [Astro](https://inth.com/docs/sdk/astro/quickstart) |
| [`@inth/nuxt`](packages/sdk/nuxt/README.md) | Nuxt 3 and 4 module with SSR, static hosting, and build-time manifest | [Nuxt](https://inth.com/docs/sdk/nuxt/quickstart) |
| [`@inth/vue`](packages/sdk/vue/README.md) | Vue 3 plugin, components, and composables | [Vue](https://inth.com/docs/sdk/vue/quickstart) |
| [`@inth/svelte`](packages/sdk/svelte/README.md) | Svelte 5 and SvelteKit components, stores, and request loading | [Svelte](https://inth.com/docs/sdk/svelte/quickstart), [SvelteKit](https://inth.com/docs/sdk/sveltekit/quickstart) |
| [`@inth/angular`](packages/sdk/angular/README.md) | Angular 20, 21, and 22 standalone components, signals, and SSR | [Angular](https://inth.com/docs/sdk/angular/quickstart) |
| [`@inth/solid`](packages/sdk/solid/README.md) | Solid 2 Vite components, hooks, and headless primitives | [Solid](https://inth.com/docs/sdk/solid/quickstart) |
| [`@inth/sdk`](packages/sdk/sdk/README.md) | Plain HTML script tag (Webflow, WordPress, Framer) and vanilla JavaScript engine | [HTML](https://inth.com/docs/sdk/html/quickstart), [JavaScript](https://inth.com/docs/sdk/javascript/quickstart) |
| [`@inth/integrations`](packages/sdk/integrations/README.md) | Consent-gated loaders for 70+ analytics, ad pixel, tag manager, chat, and embed vendors | [Integrations](https://inth.com/docs/sdk/integrations/overview) |
| [`@inth/node`](packages/sdk/node/README.md) | Server client for Node.js, Vercel Functions, and Cloudflare Workers | [Node.js](https://inth.com/docs/sdk/node/quickstart) |
| [`github.com/inthhq/inth/packages/go`](packages/go/README.md) | Check consent in Go servers and workers and link signed-in devices | [Go](packages/sdk/docs/go/quickstart.mdx) |

### Mobile SDKs

| Package / Path | Use it for | Docs |
| --- | --- | --- |
| [`@inth/react-native`](packages/react-native/README.md) | React Native and Expo consent SDK with native iOS and Android consent engines | [React Native](packages/sdk/docs/frameworks/react-native/quickstart.mdx) |
| [`@inth/nitro-ui`](packages/nitro-ui/README.md) | NitroUI consent SDK with native iOS and Android consent engines | [NitroUI](packages/sdk/docs/frameworks/nitro-ui/quickstart.mdx) |
| [`packages/swift`](packages/swift/README.md) | SwiftUI and UIKit native consent SDK (`InthCore`, `InthApple`, `InthConsentUI`); root `Package.swift` points here | [Swift](packages/sdk/docs/frameworks/swift/quickstart.mdx) |
| [`packages/android`](packages/android/README.md) | Kotlin and Jetpack Compose Android consent SDK (`com.inth:inth-core`, `inth-android`, `inth-consent-ui`) | [Android](packages/sdk/docs/frameworks/android/quickstart.mdx) |

## Next.js example

A Next.js App Router app with the folding `ConsentBanner`, `PrivacyChoicesLink`, and PostHog held until the visitor allows analytics:

```bash
pnpm add @inth/nextjs @inth/integrations
```

Set `NEXT_PUBLIC_INTH_PROJECT_URL` to your Inth project URL in `.env.local`, then add three files:

```ts
// next.config.ts
import { withConsentManifest } from "@inth/nextjs/build";
import type { NextConfig } from "next";

const nextConfig = {} satisfies NextConfig;

export default withConsentManifest(nextConfig);
```

```ts
// inth.config.ts
import { posthog } from "@inth/integrations/posthog";
import { defineConsentConfig } from "@inth/nextjs";

export default defineConsentConfig({
  scripts: [
    posthog({
      id: "phc_your_project_key",
      initOptions: { cookieless_mode: "never" },
      loadMode: "after-consent",
    }),
  ],
});
```

```tsx
// app/layout.tsx
import { ConsentBanner, InthProvider, PrivacyChoicesLink } from "@inth/nextjs";
import { resolveConsent } from "@inth/nextjs/server";
import type { ReactNode } from "react";

import "./globals.css";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {/* Not awaited: the page renders while consent resolves. */}
        <InthProvider state={resolveConsent()}>
          {children}
          <ConsentBanner />
          <footer>
            <PrivacyChoicesLink />
          </footer>
        </InthProvider>
      </body>
    </html>
  );
}
```

The layout stays a Server Component, with no `'use client'` wrapper and no stylesheet import. See the [Next.js quickstart](https://inth.com/docs/sdk/next/quickstart) or [`packages/sdk/README.md`](packages/sdk/README.md) for other frameworks.

## Integrations

[`@inth/integrations`](packages/sdk/integrations/README.md) ships consent-aware loaders for 70+ web vendors (see the [integrations overview](https://inth.com/docs/sdk/integrations/overview)):

- **Tag managers:** Google Tag Manager, Cloudflare Zaraz
- **Analytics:** Google tag (GA4 and Google Ads), Adobe Analytics, Ahrefs Analytics, Amplitude, Clay, Cloudflare Web Analytics, Databuddy, Fathom, FullStory, Gainsight PX, Heap, Hightouch, Hotjar, LogRocket, Lucky Orange, Matomo, Microsoft Clarity, Mixpanel, OneDollarStats, Oracle Eloqua, Pendo, Pirsch, Plausible, PostHog, Promptwatch, RB2B, Revnu, RudderStack, Rybbit, Segment, Statable, Umami, Vercel Analytics, Vercel Speed Insights
- **Experimentation and personalization:** Adobe Target, Appcues, Dynamic Yield, Optimizely Web Experimentation, Wisepops
- **Ads and pixels:** AdRoll, Amazon Ads, Default, LinkedIn Insight Tag, LiveIntent, Meta Pixel, Microsoft UET, OpenAI Pixel, Pinterest Tag, Reddit Pixel, Snapchat Pixel, The Trade Desk, TikTok Pixel, Vector, X Pixel
- **Enrichment, email, and SMS:** ActiveCampaign, Attentive, Clearbit, Customer.io, HubSpot, Insider, Klaviyo, Marketo Munchkin, Salesforce Account Engagement
- **Chat and support:** Ada, Crisp, Front Chat, Gorgias Chat, Intercom, Zendesk Messaging
- **Monitoring and commerce:** Sentry, Shopify
- **Embeds:** YouTube and Google Maps via `ConsentGate`

## CLI

[`@inth/cli`](packages/cli/README.md) installs as a native binary (no Node.js required on macOS or Linux) or from npm:

```bash
curl -fsSL https://inth.com/cli/install.sh | sh
# or
npm install -g @inth/cli
```

Use `inth` to set up consent SDKs (`inth init`), manage organizations and projects, run Code Audit scans, triage Inbox findings, chat with Inth Agent, and configure the Inth MCP server (`inth mcp`). Add `--json` for structured output in scripts and coding agents. See the [CLI docs](https://inth.com/docs/cli).

## Docs for AI agents

Every published `@inth/*` package ships version-matched Markdown docs, `AGENTS.md`, and `SKILL.md` inside the package (for example `node_modules/@inth/nextjs/AGENTS.md`). On the web:

- [Setup skill (`inth.com/SKILL.md`)](https://inth.com/SKILL.md): end-to-end `@inth/*` SDK setup instructions for coding agents.
- [Site index (`inth.com/llms.txt`)](https://inth.com/llms.txt): products, pricing, comparisons, and SDK quickstarts.
- [Docs index (`inth.com/docs/llms.txt`)](https://inth.com/docs/llms.txt) and [full Markdown context (`inth.com/docs/llms-full.txt`)](https://inth.com/docs/llms-full.txt).

## Repository layout

| Path | Contents |
| --- | --- |
| [`packages/cli`](packages/cli/README.md) | Native `@inth/cli` source and tests. |
| [`packages/sdk`](packages/sdk/README.md) | Web and server SDK packages and the SDK docs source in `packages/sdk/docs`. |
| `packages/react-native`, `packages/swift`, `packages/android` | Mobile consent SDKs and `packages/native-protocol` shared fixtures. |
| `apps`, `examples`, `benchmarks`, `internals` | Storybooks, example apps, benchmarks, and test fixtures. |
| `scripts` | SDK repository tooling and its tests. |

## Development

The workspace uses Node.js 24 and the pnpm version declared in [`package.json`](package.json).

```sh
pnpm install
```

Run CLI checks with `pnpm check`. Run SDK tasks from the root with `sdk:*` scripts (`pnpm sdk:build`, `pnpm sdk:check-types`, `pnpm sdk:lint`, `pnpm sdk:test`); several SDK scripts still need Bun 1.3.11.

Maintainers can find release instructions in [publishing with Tegami](.tegami/README.md) and docs checks in [documentation maintenance](.github/DOCUMENTATION.md).

## Support

- Join our [Discord community](https://inth.com/discord)
- Open an issue on [GitHub](https://github.com/inthhq/inth/issues)
- Visit [inth.com](https://inth.com?utm_source=github&utm_medium=repo_homepage) and use the chat widget
- Email [support@inth.com](mailto:support@inth.com)

## Contributing

Read the [contribution guidelines](.github/CONTRIBUTING.md) before opening a pull request.

## Security

Do not open a public issue for a security vulnerability. Report it privately through [GitHub's vulnerability reporting](https://github.com/inthhq/inth/security/advisories/new).

## License

[Apache 2.0](LICENSE).
