<p align="center">
  <a href="https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Fangular">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/inthhq/inth/main/.github/assets/inth-readme-banner-dark.png">
      <img src="https://raw.githubusercontent.com/inthhq/inth/main/.github/assets/inth-readme-banner-light.png" alt="Inth: the privacy platform for websites and apps">
    </picture>
  </a>
</p>

# @inth/angular: Angular cookie banner and cookie consent components

<p>
<a href="https://www.npmjs.com/package/@inth/angular"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/npm/%40inth%2Fangular.svg?variant=outline&mode=dark"><img src="https://shieldcn.dev/npm/%40inth%2Fangular.svg?variant=outline&mode=light" alt="Latest NPM Version"></picture></a>
<a href="https://github.com/inthhq/inth"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/inthhq/inth/stars.svg?variant=outline&mode=dark"><img src="https://shieldcn.dev/github/inthhq/inth/stars.svg?variant=outline&mode=light" alt="Stars"></picture></a>
<a href="https://github.com/inthhq/inth/blob/main/LICENSE"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/inthhq/inth/license.svg?variant=outline&mode=dark"><img src="https://shieldcn.dev/github/inthhq/inth/license.svg?variant=outline&mode=light" alt="License"></picture></a>
<a href="https://inth.com/discord"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/discord/1312171102268690493.svg?variant=outline&mode=dark"><img src="https://shieldcn.dev/discord/1312171102268690493.svg?variant=outline&mode=light" alt="Discord"></picture></a>
<a href="https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Fangular"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/Made%20By-Inth-ffc803.svg?color=ffc803&labelTextColor=000000&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIGZpbGw9Im5vbmUiIHZpZXdCb3g9IjAgMCAzOTMgNDAwIj48cGF0aCBmaWxsPSIjMDAwIiBkPSJNMTgyLjY2MiAwdjM2Ljg5NWgtNTkuMDMxdjgyLjczM2g1OS4wMzF2MzYuODkzSDI3LjQ4MnYtMzYuODkzaDU5LjAzVjM2Ljg5NWgtNTkuMDNWMHpNMzIxLjk0MSA4OS44NVYwaDM1LjM1NXYxNTYuNTIxaC0yNS43MTNsLTg2LjEzNy05MC4zNjR2OTAuMzY0aC0zNS4zNTVWMGgyNi4zNTV6Ii8%2BPHBhdGggZmlsbD0iIzAwMCIgZmlsbC1ydWxlPSJldmVub2RkIiBkPSJNMzE4LjU3MSAxODUuNzE0aDc0LjI4NlY0MDBIMFYxODUuNzE0aDI3Mi44NTd2LTQ3LjE0M3ptLTI5MS4wOSAyOC45Njl2MzcuMTE4aDU4LjEzN3YxMTkuNjI4aDM2Ljg5NVYyNTEuODAxaDU4LjU4NHYtMzcuMTE4em0xODIuNjEuMjI0djE1Ni41MjJoMzYuODk0VjMxMy41OWg3My4zNDF2NTcuODM5aDM3LjExOFYyMTQuOTA3aC0zNy4xMTh2NjEuNzg4aC03My4zNDF2LTYxLjc4OHoiIGNsaXAtcnVsZT0iZXZlbm9kZCIvPjwvc3ZnPg%3D%3D&valueColor=000000&mode=dark"><img src="https://shieldcn.dev/badge/Made%20By-Inth-ffc803.svg?color=ffc803&labelTextColor=000000&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIGZpbGw9Im5vbmUiIHZpZXdCb3g9IjAgMCAzOTMgNDAwIj48cGF0aCBmaWxsPSIjMDAwIiBkPSJNMTgyLjY2MiAwdjM2Ljg5NWgtNTkuMDMxdjgyLjczM2g1OS4wMzF2MzYuODkzSDI3LjQ4MnYtMzYuODkzaDU5LjAzVjM2Ljg5NWgtNTkuMDNWMHpNMzIxLjk0MSA4OS44NVYwaDM1LjM1NXYxNTYuNTIxaC0yNS43MTNsLTg2LjEzNy05MC4zNjR2OTAuMzY0aC0zNS4zNTVWMGgyNi4zNTV6Ii8%2BPHBhdGggZmlsbD0iIzAwMCIgZmlsbC1ydWxlPSJldmVub2RkIiBkPSJNMzE4LjU3MSAxODUuNzE0aDc0LjI4NlY0MDBIMFYxODUuNzE0aDI3Mi44NTd2LTQ3LjE0M3ptLTI5MS4wOSAyOC45Njl2MzcuMTE4aDU4LjEzN3YxMTkuNjI4aDM2Ljg5NVYyNTEuODAxaDU4LjU4NHYtMzcuMTE4em0xODIuNjEuMjI0djE1Ni41MjJoMzYuODk0VjMxMy41OWg3My4zNDF2NTcuODM5aDM3LjExOFYyMTQuOTA3aC0zNy4xMTh2NjEuNzg4aC03My4zNDF2LTYxLjc4OHoiIGNsaXAtcnVsZT0iZXZlbm9kZCIvPjwvc3ZnPg%3D%3D&valueColor=000000&mode=light" alt="Made by Inth"></picture></a>
</p>

Angular cookie banner and preference center for Angular 20, 21, and 22, with consent-gated scripts. Standalone components, signals, zoneless change detection, and server rendering. Use the headless state and primitives when you want your own design.

## Key features

- Works with Angular 20, 21 and 22, zoneless or with zone.js
- `provideInth()` sets up consent once; `inject(ConsentManager)` reads it as signals anywhere
- A `ConsentBanner` (Card, Banner, Pill, or Drawer) that shows the first prompt and unfolds in place into the preference center, paired with `<inth-privacy-choices-link />` in your footer
- Server rendering with `@angular/platform-server`: the banner is in the first HTML
- Headless directives for switches (with Angular forms), accordions, tabs, dialogs and preference items
- `*inthIfConsent` keeps content out of the DOM until the visitor agrees
- Translations for 53 languages through `@inth/angular/translations/<language>`

## Prerequisites

- Angular 20, 21 or 22
- Node.js 20.19 or later
- An [Inth project](https://inth.com), or `testing()` for development and tests

## Quick start

Run the Inth CLI in your app directory:

```bash
npx @inth/cli init
```

It selects or creates an Inth project, or starts a temporary 72-hour sandbox if you are not signed in. Then it starts an installed coding agent, such as Claude Code or Codex, with a prompt that sets up Inth in your app. With no agent installed, it prints the prompt for you to paste. Before production builds, claim a sandbox with `npx @inth/cli login`.

## Manual installation

Run `ng add` at the root of your Angular workspace. It installs the package, adds `provideInth()` to your root providers, and adds `<inth-consent-banner />` to your root component:

```bash
ng add @inth/angular --project-url=https://your-project.inth.app
```

To install the package without those changes:

```bash
pnpm add @inth/angular
```

## Usage

1. Add `provideInth()` to your application providers with your `projectUrl`
2. Read consent anywhere with `inject(ConsentManager)`
3. Render `<inth-consent-banner />` once in your root component, and add `<inth-privacy-choices-link />` to your footer

```ts
// app.config.ts
import { ApplicationConfig, provideZonelessChangeDetection } from '@angular/core';
import { hosted, provideInth } from '@inth/angular';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZonelessChangeDetection(),
    provideInth({
      mode: hosted(),
      projectUrl: 'https://your-project.inth.app',
    }),
  ],
};
```

```html
<!-- Rendered only once the visitor allows marketing -->
<iframe *inthIfConsent="'marketing'; else blocked" src="https://www.youtube.com/embed/…"></iframe>
<ng-template #blocked>Allow marketing cookies to watch this video.</ng-template>
```

## Store consent records on Inth

[Inth](https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Fangular) keeps your policies and consent records. You get policy storage, consent records, audit history, and a dashboard, with no database or server to run. Set the project URL from your Inth dashboard as `projectUrl`.

For local development, previews, and tests, `testing()` keeps choices in the browser and sends no consent records. It throws in production builds.

## Documentation

See the [documentation](https://inth.com/docs/sdk/angular/quickstart) for guides, API reference, and examples.

## Docs for AI agents

This package ships its documentation as Markdown, matched to the installed version. After you install it, point your coding agent at `node_modules/@inth/angular/AGENTS.md`. It indexes every guide in `node_modules/@inth/angular/docs/`.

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

**Built by [Inth](https://inth.com?utm_source=npm&utm_medium=readme&utm_campaign=oss_readme&utm_content=%40inth%2Fangular)**
