# @inth/svelte

Folding ConsentBanner and consent-gated scripts for Svelte 5 and SvelteKit. Configure location-based consent policies, such as GDPR opt-in for EU visitors. Use headless state when you want your own design.

```bash
pnpm add @inth/svelte
```

## Key Features

- Works with Svelte 5.20 and later, and SvelteKit 2 and 3
- On SvelteKit, `loadConsent` resolves the policy on the server, so the banner is in the first HTML
- Prebuilt folding ConsentBanner (handles both the initial prompt and reopened settings) with a theme system
- Headless state for a fully custom design
- Analytics, ads, and pixels follow each visitor's choice through @inth/integrations: Google Tag Manager, Google Consent Mode v2, GA4, Meta Pixel, PostHog, and more
- Translations for 53 languages through @inth/sdk/translations

## Prerequisites

- Svelte 5.20 or later, or SvelteKit 2 or 3
- Node.js 20.19 or later
- An [Inth project](https://inth.com) (run `npx @inth/cli init` to connect one or start a temporary 72-hour sandbox without signing up, then claim with `npx @inth/cli login` before production builds), or `testing()` for development and tests

## Installation

```bash
pnpm add @inth/svelte
```

Import the Svelte components from `@inth/svelte`.

To manually install, follow the [quickstart](https://inth.com/docs/sdk/svelte/quickstart).

## Usage

1. Add `consentManifest()` from `@inth/svelte/vite` to `vite.config.ts`. It downloads your policy from `VITE_INTH_PROJECT_URL` (SvelteKit: `PUBLIC_INTH_PROJECT_URL`)
2. Wrap your app with `InthProvider` in `manifest()` mode
3. Add `ConsentBanner` near the root
4. In SvelteKit, render `InthProvider` from `@inth/svelte/kit` with the state its `loadConsent` returns; see the [SvelteKit quickstart](https://inth.com/docs/sdk/sveltekit/quickstart)
5. For the full setup, see the [Svelte quickstart docs](https://inth.com/docs/sdk/svelte/quickstart)

```svelte
<!-- src/App.svelte -->
<script lang="ts">
  import {
    ConsentBanner,
    InthProvider,
    PrivacyChoicesLink,
    manifest,
  } from '@inth/svelte';
</script>

<InthProvider mode={manifest()}>
  <main>Your app goes here.</main>
  <ConsentBanner />
  <footer>
    <PrivacyChoicesLink />
  </footer>
</InthProvider>
```

## Hosting

[Inth](https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Fsvelte) keeps your policies and consent records. You get policy storage, consent records, audit history, and a dashboard, with no database or server to run. Run `npx @inth/cli init` to connect a project or start a temporary 72-hour sandbox without signing up, then claim it with `npx @inth/cli login` before production builds. Set the project URL from your Inth dashboard as `projectUrl`.

For local development, previews, and tests, `testing()` keeps choices in the browser and sends no consent records. It throws in production builds.

## Documentation

See the [documentation](https://inth.com/docs/sdk/svelte/quickstart) for guides, API reference, and examples.

## Docs for AI Agents

This package ships its documentation as Markdown, matched to the installed version. After you install it, point your coding agent at `node_modules/@inth/svelte/AGENTS.md`. It indexes every guide in `node_modules/@inth/svelte/docs/`.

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

**Built by [Inth](https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Fsvelte)**
