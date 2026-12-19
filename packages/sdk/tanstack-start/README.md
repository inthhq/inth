<p align="center">
  <a href="https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Ftanstack-start">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/inthhq/inth/main/.github/assets/inth-readme-banner-dark.png">
      <img src="https://raw.githubusercontent.com/inthhq/inth/main/.github/assets/inth-readme-banner-light.png" alt="Inth: the privacy platform for websites and apps">
    </picture>
  </a>
</p>

# @inth/tanstack-start: TanStack Start cookie banner and cookie consent management

<p>
<a href="https://www.npmjs.com/package/@inth/tanstack-start"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/npm/%40inth%2Ftanstack-start.svg?variant=outline&mode=dark"><img src="https://shieldcn.dev/npm/%40inth%2Ftanstack-start.svg?variant=outline&mode=light" alt="Latest NPM Version"></picture></a>
<a href="https://github.com/inthhq/inth"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/inthhq/inth/stars.svg?variant=outline&mode=dark"><img src="https://shieldcn.dev/github/inthhq/inth/stars.svg?variant=outline&mode=light" alt="Stars"></picture></a>
<a href="https://github.com/inthhq/inth/blob/main/LICENSE"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/inthhq/inth/license.svg?variant=outline&mode=dark"><img src="https://shieldcn.dev/github/inthhq/inth/license.svg?variant=outline&mode=light" alt="License"></picture></a>
<a href="https://inth.com/discord"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/discord/1312171102268690493.svg?variant=outline&mode=dark"><img src="https://shieldcn.dev/discord/1312171102268690493.svg?variant=outline&mode=light" alt="Discord"></picture></a>
<a href="https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Ftanstack-start"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/Made%20By-Inth-ffc803.svg?color=ffc803&labelTextColor=000000&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIGZpbGw9Im5vbmUiIHZpZXdCb3g9IjAgMCAzOTMgNDAwIj48cGF0aCBmaWxsPSIjMDAwIiBkPSJNMTgyLjY2MiAwdjM2Ljg5NWgtNTkuMDMxdjgyLjczM2g1OS4wMzF2MzYuODkzSDI3LjQ4MnYtMzYuODkzaDU5LjAzVjM2Ljg5NWgtNTkuMDNWMHpNMzIxLjk0MSA4OS44NVYwaDM1LjM1NXYxNTYuNTIxaC0yNS43MTNsLTg2LjEzNy05MC4zNjR2OTAuMzY0aC0zNS4zNTVWMGgyNi4zNTV6Ii8%2BPHBhdGggZmlsbD0iIzAwMCIgZmlsbC1ydWxlPSJldmVub2RkIiBkPSJNMzE4LjU3MSAxODUuNzE0aDc0LjI4NlY0MDBIMFYxODUuNzE0aDI3Mi44NTd2LTQ3LjE0M3ptLTI5MS4wOSAyOC45Njl2MzcuMTE4aDU4LjEzN3YxMTkuNjI4aDM2Ljg5NVYyNTEuODAxaDU4LjU4NHYtMzcuMTE4em0xODIuNjEuMjI0djE1Ni41MjJoMzYuODk0VjMxMy41OWg3My4zNDF2NTcuODM5aDM3LjExOFYyMTQuOTA3aC0zNy4xMTh2NjEuNzg4aC03My4zNDF2LTYxLjc4OHoiIGNsaXAtcnVsZT0iZXZlbm9kZCIvPjwvc3ZnPg%3D%3D&valueColor=000000&mode=dark"><img src="https://shieldcn.dev/badge/Made%20By-Inth-ffc803.svg?color=ffc803&labelTextColor=000000&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIGZpbGw9Im5vbmUiIHZpZXdCb3g9IjAgMCAzOTMgNDAwIj48cGF0aCBmaWxsPSIjMDAwIiBkPSJNMTgyLjY2MiAwdjM2Ljg5NWgtNTkuMDMxdjgyLjczM2g1OS4wMzF2MzYuODkzSDI3LjQ4MnYtMzYuODkzaDU5LjAzVjM2Ljg5NWgtNTkuMDNWMHpNMzIxLjk0MSA4OS44NVYwaDM1LjM1NXYxNTYuNTIxaC0yNS43MTNsLTg2LjEzNy05MC4zNjR2OTAuMzY0aC0zNS4zNTVWMGgyNi4zNTV6Ii8%2BPHBhdGggZmlsbD0iIzAwMCIgZmlsbC1ydWxlPSJldmVub2RkIiBkPSJNMzE4LjU3MSAxODUuNzE0aDc0LjI4NlY0MDBIMFYxODUuNzE0aDI3Mi44NTd2LTQ3LjE0M3ptLTI5MS4wOSAyOC45Njl2MzcuMTE4aDU4LjEzN3YxMTkuNjI4aDM2Ljg5NVYyNTEuODAxaDU4LjU4NHYtMzcuMTE4em0xODIuNjEuMjI0djE1Ni41MjJoMzYuODk0VjMxMy41OWg3My4zNDF2NTcuODM5aDM3LjExOFYyMTQuOTA3aC0zNy4xMTh2NjEuNzg4aC03My4zNDF2LTYxLjc4OHoiIGNsaXAtcnVsZT0iZXZlbm9kZCIvPjwvc3ZnPg%3D%3D&valueColor=000000&mode=light" alt="Made by Inth"></picture></a>
</p>

TanStack Start cookie banner and preference center, with consent-gated scripts. A server function in the root loader resolves each visitor's consent policy, such as GDPR opt-in in the EU, so the banner is in the first HTML.

## Key features

- Works with `@tanstack/react-start` 1.168.60 or a later 1.x release, including TanStack Start 1.0, on React 18 or 19
- The root route loader resolves each visitor's policy on the server, so the banner is in the first HTML and does not appear late
- Your policy downloads at build time with `consentManifest()` and stays on the server
- Request middleware reads CDN location, language, and Global Privacy Control headers
- Prerendered pages and static hosts work too, with `createConsentRoute()` for same-origin consent requests
- Prebuilt `ConsentBanner` that shows the first prompt and unfolds in place into the preference center, with a theme system
- Headless hooks for a fully custom design
- Analytics, ads, and pixels follow each visitor's choice through `@inth/integrations`, including Google Tag Manager, Google Consent Mode v2, GA4, Meta Pixel, and PostHog
- IAB TCF 2.4 `IABConsentBanner` and hooks through the `@inth/react/iab` subpath
- Translations for 53 languages through `@inth/tanstack-start/translations/<language>`

## Prerequisites

- `@tanstack/react-start` 1.168.60 or a later 1.x release, including TanStack Start 1.0
- `@tanstack/react-router` 1.170.41 or a later 1.x release, at the version your `@tanstack/react-start` release depends on. TanStack Start 1.0 needs at least 1.170.43
- Vite 7 or later, or Vite 8 or later for TanStack Start 1.0
- React 18 or 19
- Node.js 20.19 or later, or Node.js 22.12 or later for TanStack Start 1.0
- An [Inth project](https://inth.com), or `testing()` for development and tests

## Quick start

Run the Inth CLI in your app directory:

```bash
npx @inth/cli init
```

It selects or creates an Inth project, or starts a temporary 72-hour sandbox if you are not signed in. Then it starts an installed coding agent, such as Claude Code or Codex, with a prompt that sets up Inth in your app. With no agent installed, it prints the prompt for you to paste. Before production builds, claim a sandbox with `npx @inth/cli login`.

## Manual installation

```bash
pnpm add @inth/tanstack-start
```

Components inject their own styles automatically. Only Tailwind CSS 3 apps need a manual CSS import; see [stylesheets and CSS layers](https://inth.com/docs/sdk/customization/stylesheets).

## Usage

1. Set `VITE_INTH_PROJECT_URL` to your Inth project URL in `.env`
2. Add `consentManifest()` from `@inth/tanstack-start/build` to `vite.config.ts`, before `tanstackStart()`. It downloads your policy at build time and keeps it on the server

```ts
// vite.config.ts
import { consentManifest } from '@inth/tanstack-start/build';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [consentManifest(), tanstackStart(), viteReact()],
});
```

3. Resolve the consent state in the root route loader with `createConsentStateHandler()` in a server function, and pass it to `InthProvider`

```tsx
// src/routes/__root.tsx
import { createRootRoute, Outlet } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import {
  ConsentBanner,
  InthProvider,
  PrivacyChoicesLink,
} from '@inth/tanstack-start';
import {
  consentLoaderOptions,
  createConsentStateHandler,
} from '@inth/tanstack-start/server';

const getConsentState = createServerFn({ method: 'GET' }).handler(
  createConsentStateHandler()
);

export const Route = createRootRoute({
  ...consentLoaderOptions,
  loader: async () => ({ consent: await getConsentState() }),
  component: RootComponent,
});

function RootComponent() {
  const { consent } = Route.useLoaderData();
  return (
    <InthProvider state={consent}>
      <Outlet />
      <ConsentBanner />
      <footer>
        <PrivacyChoicesLink />
      </footer>
    </InthProvider>
  );
}
```

4. For the full setup, see the [TanStack Start quickstart](https://inth.com/docs/sdk/tanstack-start/quickstart)

## Store consent records on Inth

[Inth](https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Ftanstack-start) keeps your policies and consent records. You get policy storage, consent records, audit history, and a dashboard, with no database or server to run. Set the project URL from your Inth dashboard as `projectUrl`.

For local development, previews, and tests, `testing()` keeps choices in the browser and sends no consent records. It throws in production builds.

## Documentation

See the [documentation](https://inth.com/docs/sdk/tanstack-start/quickstart) for guides, API reference, and examples.

## Docs for AI agents

This package ships its documentation as Markdown, matched to the installed version. After you install it, point your coding agent at `node_modules/@inth/tanstack-start/AGENTS.md`. It indexes every guide in `node_modules/@inth/tanstack-start/docs/`.

On the web, every page of the [Inth docs](https://inth.com/docs) has a Markdown version, and [llms.txt](https://inth.com/docs/llms.txt) lists them all.

## Support

- Join our [Discord community](https://inth.com/discord)
- Open an issue on our [GitHub repository](https://github.com/inthhq/inth/issues)
- Visit [inth.com](https://inth.com) and use the chat widget
- Contact our support team via email [support@inth.com](mailto:support@inth.com)

## Contributing

- Read the [contribution guidelines](https://github.com/inthhq/inth/blob/main/.github/CONTRIBUTING.md) before you open a pull request
- Open an issue or pull request on [GitHub](https://github.com/inthhq/inth)

## Security

Do not open a public issue for a security vulnerability. Report it privately through [GitHub's vulnerability reporting](https://github.com/inthhq/inth/security/advisories/new). We examine every valid report.

- Do not share the vulnerability in public forums, issues, or pull requests
- Give the steps to reproduce it and the versions it affects
- Give us time to release a fix before you disclose it

## License

[Apache License 2.0](https://github.com/inthhq/inth/blob/main/LICENSE)

---

**Built by [Inth](https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Ftanstack-start)**
