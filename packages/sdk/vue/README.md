# @inth/vue

Folding ConsentBanner and consent-gated scripts for Vue 3, with consent policies you set by location, such as GDPR opt-in or CCPA opt-out. A Vue plugin with composables when you want your own design. Nuxt apps use @inth/nuxt.

```bash
pnpm add @inth/vue
```

## Key Features

- A Vue plugin for Vite apps, with `consentManifest()` to bundle your policy at build time
- Prebuilt folding ConsentBanner (handles both the initial prompt and reopened settings) with a theme system
- Composables for a fully custom design
- Analytics, ads, and pixels follow each visitor's choice through @inth/integrations: Google Tag Manager, Google Consent Mode v2, GA4, Meta Pixel, PostHog, and more
- Folding IAB TCF 2.4 IABConsentBanner component
- Translations for 53 languages through `@inth/vue/translations/<language>`, or all of them through `@inth/vue/translations/all`

## Prerequisites

- Vue 3.5 or later
- Node.js 20.19 or later
- An [Inth project](https://inth.com) (run `npx @inth/cli init` to connect one or start a temporary 72-hour sandbox without signing up, then claim with `npx @inth/cli login` before production builds), or `testing()` for development and tests

## Installation

```bash
pnpm add @inth/vue
```

## Usage

1. Add `consentManifest()` from `@inth/vue/vite` to `vite.config.ts`
2. Install the plugin with `app.use(inth, { mode: hosted() })` from `@inth/vue/vue-plugin`, and render `InthProvider` and `PrivacyChoicesLink` in `src/App.vue`

```vue
<!-- src/App.vue -->
<script setup lang="ts">
import { InthProvider, PrivacyChoicesLink } from '@inth/vue/vue-plugin';
</script>

<template>
  <InthProvider />
  <main>Your app goes here.</main>
  <footer>
    <PrivacyChoicesLink />
  </footer>
</template>
```

3. For the full setup, see the [Vue quickstart](https://inth.com/docs/sdk/vue/quickstart)

## Hosting

[Inth](https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Fvue) keeps your policies and consent records. You get policy storage, consent records, audit history, and a dashboard, with no database or server to run. Run `npx @inth/cli init` to connect a project or start a temporary 72-hour sandbox without signing up, then claim it with `npx @inth/cli login` before production builds. Set the project URL from your Inth dashboard as `projectUrl`.

For local development, previews, and tests, `testing()` keeps choices in the browser and sends no consent records. It throws in production builds.

## Documentation

See the [documentation](https://inth.com/docs/sdk/vue/quickstart) for guides, API reference, and examples.

## Docs for AI Agents

This package ships its documentation as Markdown, matched to the installed version. After you install it, point your coding agent at `node_modules/@inth/vue/AGENTS.md`. It indexes every guide in `node_modules/@inth/vue/docs/`.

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

**Built by [Inth](https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Fvue)**
