# @inth/astro

Cookie banner and consent-gated scripts for Astro 5, 6, and 7. Middleware resolves each request's consent policy, such as GDPR opt-in in the EU. The banner and its customize settings render as plain `.astro` markup with no UI framework JavaScript required.

```bash
pnpm add @inth/astro
```

## Key Features

- Visitors download no UI framework for the banner or its customize settings
- Optional Svelte, React, or Vue island support when using IAB TCF
- Static output works on any static host with `hosted()`. Server output resolves each visitor's policy, so the banner is in the first HTML
- Geo-aware middleware reads location and language headers from your host
- Analytics, ads, and pixels follow each visitor's choice through @inth/integrations: Google Tag Manager, Google Consent Mode v2, GA4, Meta Pixel, PostHog, and more
- IAB TCF 2.4 banner and dialog components

## Prerequisites

- Astro 5, 6, or 7
- A server adapter for server output, or none for static output
- One of `@astrojs/svelte`, `@astrojs/react`, or `@astrojs/vue` only if you enable IAB TCF
- An [Inth project](https://inth.com) (free sign-up), or `testing()` for development and tests

## Installation

```bash
pnpm add @inth/astro @astrojs/node
```

`@astrojs/node` is the server adapter in the example below. Use your host's adapter instead, or leave it out for static output.

## Usage

1. Set `PUBLIC_INTH_PROJECT_URL` to your Inth project URL in `.env`
2. Register `inth()` in `astro.config.mjs`

```js
// astro.config.mjs
import node from '@astrojs/node'
import { defineConfig } from 'astro/config'
import inth from '@inth/astro'

export default defineConfig({
  adapter: node({ mode: 'standalone' }),
  integrations: [inth()],
  output: 'server',
})
```

3. Add `ConsentScript` to `<head>`, and `ConsentBanner` and `ConsentDialogLink` to your layout, from `@inth/astro/components`
4. For static output, the full layout, and island options, see the [Astro quickstart](https://inth.com/docs/frameworks/astro/quickstart)

## Hosting

[Inth](https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Fastro) keeps your policies and consent records. You get policy storage, consent records, audit history, and a dashboard, with no database or server to run. Sign-up is free. Set the project URL from your Inth dashboard as `projectUrl`.

For local development, previews, and tests, `testing()` keeps choices in the browser and sends no consent records. It throws in production builds.

## Documentation

See the [documentation](https://inth.com/docs/frameworks/astro/quickstart) for guides, API reference, and examples.

## Docs for AI Agents

This package ships its documentation as Markdown, matched to the installed version. After you install it, point your coding agent at `node_modules/@inth/astro/AGENTS.md`. It indexes every guide in `node_modules/@inth/astro/docs/`.

On the web, every page of the [Inth docs](https://inth.com/docs) has a Markdown version, and [llms.txt](https://inth.com/docs/llms.txt) lists them all.

## Support

- Join our [Discord community](https://c15t.link/discord)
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

**Built by [Inth](https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Fastro)**
