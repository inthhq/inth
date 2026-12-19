# Inth shadcn registry

Source for the Inth items in the shadcn registry, served from
`https://inth.com/r`. Each provider uses the Inth SDK's folding banner and
draggable toolbar. The installed files connect them to your shadcn
theme. The SDK supplies the policy, wording, vendor choices and actions.

## Install a managed cookie banner

Inth hosts your policies and consent records. For the self-hosted community edition, see [c15t](https://c15t.com/docs) and its separate `@c15t` registry.

Add this entry under `registries` in your existing `components.json`. Keep the other settings. This also works when the CLI reports `Unknown registry "@inth"`.

```json
{
  "registries": {
    "@inth": "https://inth.com/r/{style}/{name}.json"
  }
}
```

Search the registry with `npx shadcn@latest search @inth -q "managed consent"`. For a new setup, install one provider.

| App | Command |
| --- | --- |
| Next.js App Router | `npx shadcn@latest add @inth/next-inth-provider` |
| React with Vite | `npx shadcn@latest add @inth/react-inth-provider` |
| TanStack Start | `npx shadcn@latest add @inth/tanstack-start-inth-provider` |

Choose **Customize** to expand category and vendor settings inside the banner. After a choice, the privacy button on the toolbar reopens the banner with the saved settings.

Search lists four items per framework. The provider installs the banner and toolbar. Add the gate separately to keep an embed from loading until the visitor allows its category. If you already have a provider, install just the components you need.

| Component | React | Next.js | TanStack Start |
| --- | --- | --- | --- |
| Banner | `@inth/react-consent-banner` | `@inth/next-consent-banner` | `@inth/tanstack-start-consent-banner` |
| Toolbar | `@inth/react-inth-toolbar` | `@inth/next-inth-toolbar` | `@inth/tanstack-start-inth-toolbar` |
| Gate | `@inth/react-consent-gate` | `@inth/next-consent-gate` | `@inth/tanstack-start-consent-gate` |

For React with Vite, use `consentManifest({ staticBanner: false })`. The static HTML cannot see the shadcn theme. This also lets visitors reopen settings after a reload on SDK versions through 1.0.11.

Follow the [shadcn setup guide](https://inth.com/docs/sdk/guides/shadcn) to mount the provider and verify a choice. Replace the demo project URL in `.env.local` and your host's build settings. Use `NEXT_PUBLIC_INTH_PROJECT_URL` for Next.js and `VITE_INTH_PROJECT_URL` for React and TanStack Start. Include any path prefix and rebuild.

## Layout

| Path | What it holds |
| --- | --- |
| `registry/shared` | Shared UI items, including the banner, toolbar and gate |
| `registry/aria` | React Aria overrides for components with different props |
| `registry/setup/<framework>` | The `inth-provider` item and, for Next.js, `inth.config.ts` |
| `src/items.ts` | Item names, titles, descriptions, install notes and the Inth range |
| `src/build-registry.ts` | Turns the sources into one JSON file per item per style |
| `vendor/<base>` | Copies of the shadcn components the items import, used for type-checking and browser tests |

Every UI item ships three times, as `next-*`, `react-*` and
`tanstack-start-*`. The build writes the Next.js and TanStack Start copies
by pointing `@inth/react` imports at `@inth/nextjs` or `@inth/tanstack-start`.
Nothing else changes. Each framework has its own `inth-provider`, because
that's where the setups differ.

The `inth-provider` item installs `components/inth/inth-provider.tsx`. Its
`InthProvider` wraps the SDK's `InthProvider`, imported as `InthSdkProvider`,
and renders `ConsentBanner` and `InthToolbar`. The toolbar wraps the SDK's
`ConsentBannerTriggerToolbar`. Its privacy button appears after a choice.
App actions passed to `actions` stay visible. The SDK banner includes its
own branding and settings.

The banner and toolbar use the app's card, text and border colors. The
toolbar pairs the SDK's Choicemark with `--card-foreground` on `--card`.
Hover uses `--muted`. The banner uses `--primary` for enabled switches and
filled primary buttons. Edit the token mappings in the installed components
to change those colors without changing the rest of your app.

The build writes a JSON file for every item. It omits items marked
`unlisted` from each style's search index so older commands and direct
URLs keep working.

shadcn requests items at `{style}/{name}.json` using the project's `style`
value. A `new-york` project on Tailwind v4 requests `new-york-v4` instead.
The build writes a folder for each of the 27 styles. Items that share a base
are identical apart from their file paths and the URLs of the items they
depend on.

## Writing items

- Write in shadcn's style: 2-space indent, double quotes, no semicolons,
  function declarations. Oxfmt skips `registry/`, and `oxlint.sdk.config.ts`
  has an override for it.
- Import Inth only from `@inth/react` and `@inth/react/headless`. Any other
  Inth entry point fails the build, because the other frameworks have no
  twin for it.
- Import local code only from `@/components/ui/*`, `@/components/inth/*` and
  `@/lib/utils`. shadcn rewrites those to the project's aliases.
- A `@/components/ui/*` import must be vendored for every base, so
  `check-types` covers it.
- Use `registry/shared` for all bases. Add a matching `registry/aria` file
  only when React Aria needs different props. Keep the behavior the same.
- The build derives dependencies from imports. Don't list them in
  `src/items.ts`.

When an item starts using a hook or prop from a newer Inth release, raise
`inthRange` in `src/items.ts`.

## Commands

Build the SDK dependencies and run the same registry tests as CI from the
repo root. Install Chromium once with the workspace's Playwright version.

```bash
pnpm --filter @inth/shadcn-registry exec playwright install chromium
pnpm exec turbo run test --filter=@inth/shadcn-registry
```

For individual checks, run these from `apps/shadcn-registry` after the build.

```bash
bun run build         # write dist/r for https://inth.com/r
bun run check-types   # each base against its vendored components, plus each framework's copies
bun run test          # registry output, shadcn resolution and the stock SDK comparison
bun run lint
bun run fixtures      # real shadcn projects, see below
```

### Compare the shadcn provider with the stock SDK

The default test suite builds the React provider from the registry and
builds a second app with the stock `@inth/react` components. It opens each
production bundle in a separate Chromium session. Both use the same local
project and two Marketing vendors. Once you set up the workspace and
Chromium, the test runs without an account or a network install.

The Vite build keeps the SDK under `node_modules/@inth` so the check covers
the same code splitting as an installed package. The test compares the
first prompt, Customize, vendor controls, Marketing enabled, the toolbar
after saving, keyboard focus after a reload and reopened settings. It checks the
accessibility tree and the positions and sizes of controls within two
CSS pixels. It also checks the rendered shadcn colors against the neutral
Nova theme in light and dark mode, including hover and keyboard focus on
the toolbar. The stock SDK keeps its own colors.

Run just this comparison with `pnpm exec vp test run src/__tests__/sdk-parity.test.ts`.
Review the paired `-stock.png` and `-shadcn.png` files in
`test-results/sdk-parity/` when changing the UI. The four window sizes cover
Radix, Base UI and React Aria, including dark mode and a 320px phone.

### Install the items in real projects

`fixtures` scaffolds a shadcn project for each framework and base with
`shadcn init`, serves the registry from memory, runs `shadcn add` for every
item, declares two marketing vendors, and type-checks the result. It packs
each framework's built `@inth` package and the `@inth` packages it depends on, and the
projects install those tarballs the way they would install a release. The
TanStack Start fixtures also replace `src/routes/__root.tsx` with the root
route the install notes describe. Projects live in
`<tmp>/inth-shadcn-fixtures`, where `<tmp>` is the system temp directory
(`os.tmpdir()`), and are reused between runs. Pass `--fresh` to
scaffold them again, or narrow the run:

```bash
bun run fixtures --framework next --base aria
```

Pass `--browser` to also build each project for production and click
through it in Chromium. The run expands the banner, grants Marketing while
refusing one vendor, reloads and reopens settings from the toolbar. It verifies
both switches, withdraws Marketing and checks the gate. Separate builds
exercise older installs with a custom settings button. The tests check the
"Consent by" links. For Next.js and TanStack Start they also check that the
server HTML includes the banner only on a first visit. Each build uses an isolated local
project. The test checks the destination of the consent command, its
`recorded` status, and the resulting Marketing grant. Installing the shadcn
templates still needs network access.

```bash
bun run fixtures --browser
```

Each fixture writes its command output to
`<tmp>/inth-shadcn-fixtures/<framework>-<base>.log`. A failed browser step
saves a screenshot next to it.

## Refreshing the vendored components

The vendored files are shadcn's own components, as `shadcn init` installs
them. To refresh them after a shadcn release, run `bun run fixtures --fresh`
and copy `components/ui` and `lib/utils.ts` from each
`<tmp>/inth-shadcn-fixtures/react-<base>/src` into `vendor/<base>`.

## Deploying

The items pin their `@inth/*` framework package at `^1.0.6`, the first
release with the translated new-tab cue used by the branding link. When you raise `inthRange`,
publish that release before deploying, or installs fail to resolve the
dependency.

inth.com builds the registry from the SDK revision its docs are pinned to,
so the items match the docs, and serves it at `https://inth.com/r`. To
build it yourself:

```bash
bun run build
```

`https://inth.com/r/radix-nova/registry.json` lists the items for the
`radix-nova` style. Serve the files as `application/json`. The shadcn CLI
fetches them from Node, so they don't need CORS headers.

Set `REGISTRY_BASE_URL` to build for another host, such as a preview
deployment. Cross-item dependencies use full URLs, so the output only works
at the URL it was built for.
