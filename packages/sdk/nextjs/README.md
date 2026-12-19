<p align="center">
  <a href="https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Fnextjs">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/inthhq/inth/main/.github/assets/inth-readme-banner-dark.png">
      <img src="https://raw.githubusercontent.com/inthhq/inth/main/.github/assets/inth-readme-banner-light.png" alt="Inth: the privacy platform for websites and apps">
    </picture>
  </a>
</p>

# @inth/nextjs: Cookie consent for Next.js

<p>
<a href="https://www.npmjs.com/package/@inth/nextjs"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/npm/%40inth%2Fnextjs.svg?variant=outline&mode=dark"><img src="https://shieldcn.dev/npm/%40inth%2Fnextjs.svg?variant=outline&mode=light" alt="Latest NPM Version"></picture></a>
<a href="https://github.com/inthhq/inth"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/inthhq/inth/stars.svg?variant=outline&mode=dark"><img src="https://shieldcn.dev/github/inthhq/inth/stars.svg?variant=outline&mode=light" alt="Stars"></picture></a>
<a href="https://github.com/inthhq/inth/blob/main/LICENSE"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/inthhq/inth/license.svg?variant=outline&mode=dark"><img src="https://shieldcn.dev/github/inthhq/inth/license.svg?variant=outline&mode=light" alt="License"></picture></a>
<a href="https://inth.com/discord"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/discord/1312171102268690493.svg?variant=outline&mode=dark"><img src="https://shieldcn.dev/discord/1312171102268690493.svg?variant=outline&mode=light" alt="Discord"></picture></a>
<a href="https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Fnextjs"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/Made%20By-Inth-ffc803.svg?color=ffc803&labelTextColor=000000&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIGZpbGw9Im5vbmUiIHZpZXdCb3g9IjAgMCAzOTMgNDAwIj48cGF0aCBmaWxsPSIjMDAwIiBkPSJNMTgyLjY2MiAwdjM2Ljg5NWgtNTkuMDMxdjgyLjczM2g1OS4wMzF2MzYuODkzSDI3LjQ4MnYtMzYuODkzaDU5LjAzVjM2Ljg5NWgtNTkuMDNWMHpNMzIxLjk0MSA4OS44NVYwaDM1LjM1NXYxNTYuNTIxaC0yNS43MTNsLTg2LjEzNy05MC4zNjR2OTAuMzY0aC0zNS4zNTVWMGgyNi4zNTV6Ii8%2BPHBhdGggZmlsbD0iIzAwMCIgZmlsbC1ydWxlPSJldmVub2RkIiBkPSJNMzE4LjU3MSAxODUuNzE0aDc0LjI4NlY0MDBIMFYxODUuNzE0aDI3Mi44NTd2LTQ3LjE0M3ptLTI5MS4wOSAyOC45Njl2MzcuMTE4aDU4LjEzN3YxMTkuNjI4aDM2Ljg5NVYyNTEuODAxaDU4LjU4NHYtMzcuMTE4em0xODIuNjEuMjI0djE1Ni41MjJoMzYuODk0VjMxMy41OWg3My4zNDF2NTcuODM5aDM3LjExOFYyMTQuOTA3aC0zNy4xMTh2NjEuNzg4aC03My4zNDF2LTYxLjc4OHoiIGNsaXAtcnVsZT0iZXZlbm9kZCIvPjwvc3ZnPg%3D%3D&valueColor=000000&mode=dark"><img src="https://shieldcn.dev/badge/Made%20By-Inth-ffc803.svg?color=ffc803&labelTextColor=000000&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIGZpbGw9Im5vbmUiIHZpZXdCb3g9IjAgMCAzOTMgNDAwIj48cGF0aCBmaWxsPSIjMDAwIiBkPSJNMTgyLjY2MiAwdjM2Ljg5NWgtNTkuMDMxdjgyLjczM2g1OS4wMzF2MzYuODkzSDI3LjQ4MnYtMzYuODkzaDU5LjAzVjM2Ljg5NWgtNTkuMDNWMHpNMzIxLjk0MSA4OS44NVYwaDM1LjM1NXYxNTYuNTIxaC0yNS43MTNsLTg2LjEzNy05MC4zNjR2OTAuMzY0aC0zNS4zNTVWMGgyNi4zNTV6Ii8%2BPHBhdGggZmlsbD0iIzAwMCIgZmlsbC1ydWxlPSJldmVub2RkIiBkPSJNMzE4LjU3MSAxODUuNzE0aDc0LjI4NlY0MDBIMFYxODUuNzE0aDI3Mi44NTd2LTQ3LjE0M3ptLTI5MS4wOSAyOC45Njl2MzcuMTE4aDU4LjEzN3YxMTkuNjI4aDM2Ljg5NVYyNTEuODAxaDU4LjU4NHYtMzcuMTE4em0xODIuNjEuMjI0djE1Ni41MjJoMzYuODk0VjMxMy41OWg3My4zNDF2NTcuODM5aDM3LjExOFYyMTQuOTA3aC0zNy4xMTh2NjEuNzg4aC03My4zNDF2LTYxLjc4OHoiIGNsaXAtcnVsZT0iZXZlbm9kZCIvPjwvc3ZnPg%3D%3D&valueColor=000000&mode=light" alt="Made by Inth"></picture></a>
</p>

Use `ConsentBanner` or [your own Next.js controls](https://inth.com/docs/sdk/next/headless#minimal-example) inside `InthProvider`. Inth runs the database and stores each choice with the regional policy that applied.

## Check a hosted consent record

Under an opt-in policy, click **Reject All** in a private window. Find the refusal in your project’s [consent records](https://inth.com/docs/consent/guides/consent-records) and match the time and policy.

## Prerequisites

- Next.js 15 or 16 with React 18 or 19
- Node.js 20.19 or later
- For hosted records, use an [Inth project](https://inth.com/dashboard/sign-up?framework=next) or a CLI sandbox. Add your site to trusted origins. Claim a sandbox with `npx @inth/cli login` before production builds.
- For local tests without a project, use `testing()` from `@inth/nextjs/testing`. It sends no records and throws in production builds.

## Quick start

Run the Inth CLI in your app directory:

```bash
npx @inth/cli init
```

It selects or creates an Inth project, or starts a temporary 72-hour sandbox if you are not signed in. Then it starts an installed coding agent, such as Claude Code or Codex, with a prompt that sets up Inth in your app. With no agent installed, it prints the prompt for you to paste. Before production builds, claim a sandbox with `npx @inth/cli login`.

## Manual installation

```bash
pnpm add @inth/nextjs
```

The components include their styles. For Tailwind CSS 3, [load the stylesheet yourself](https://inth.com/docs/sdk/customization/stylesheets).

## Usage

1. For the App Router, set `NEXT_PUBLIC_INTH_PROJECT_URL` in `.env.local` and your build environment. For the [Pages Router](https://inth.com/docs/sdk/next/pages-router), use the server props guide.
2. Wrap your existing Next.js config with `withConsentManifest` from `@inth/nextjs/build` to bundle your policy at build time. Rebuild when the policy changes.

```ts
// next.config.ts
import { withConsentManifest } from '@inth/nextjs/build'
import type { NextConfig } from 'next'

const nextConfig = {} satisfies NextConfig

export default withConsentManifest(nextConfig)
```

3. Export the config from `inth.config.ts` at the project root.

```ts
// inth.config.ts
import { defineConsentConfig } from '@inth/nextjs'

export default defineConsentConfig({})
```

4. Pass `resolveConsent()` to one `InthProvider` in your root layout. Keep your existing stylesheet imports.

```tsx
// app/layout.tsx
import { ConsentBanner, InthProvider, PrivacyChoicesLink } from '@inth/nextjs';
import { resolveConsent } from '@inth/nextjs/server';
import type { ReactNode } from 'react';

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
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

5. On a privacy page, [add a custom reject button](https://inth.com/docs/sdk/next/hooks#save-from-a-visitor-action). Allow analytics, then click **Reject optional**. Check the same visitor’s record for a grant followed by a withdrawal.
6. Follow the [Next.js quickstart](https://inth.com/docs/sdk/next/quickstart) to block PostHog until the visitor allows analytics.

## Documentation

See the [documentation](https://inth.com/docs/sdk/next/quickstart) for guides, API reference, and examples.

## Verify your integration

[Check the saved choice](https://inth.com/docs/sdk/guides/verify-consent#check-the-hosted-record) in the project you connected.

## Customize your setup

- [Style the banner](https://inth.com/docs/sdk/next/customize) with theme tokens and slots.
- [Gate analytics, ads and pixels](https://inth.com/docs/sdk/next/scripts) with `@inth/integrations`.
- Import translations from `@inth/nextjs/translations/<language>` and IAB TCF components from `@inth/react/iab`.

## Docs for AI agents

This package ships its documentation as Markdown, matched to the installed version. After you install it, point your coding agent at `node_modules/@inth/nextjs/AGENTS.md`. It indexes every guide in `node_modules/@inth/nextjs/docs/`.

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

**Built by [Inth](https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Fnextjs)**
