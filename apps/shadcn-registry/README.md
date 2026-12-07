# Inth shadcn registry

Source for the Inth items in the shadcn registry, served from
`https://inth.com/r`. The items are presentation only. Each one renders the
project's own shadcn components and gets its state and actions from Inth's
headless hooks, so consent logic stays in the `@inth/react` package.

Users add the `@inth` namespace to the project's `components.json`:

```json
{
  "registries": {
    "@inth": "https://inth.com/r/{style}/{name}.json"
  }
}
```

Then they install items with the shadcn CLI:

```bash
npx shadcn add @inth/next-inth-provider
```

## Layout

| Path | What it holds |
| --- | --- |
| `registry/shared` | UI items for Radix and Base UI projects |
| `registry/aria` | UI items for React Aria projects |
| `registry/setup/<framework>` | The `inth-provider` item and, for Next.js, `inth.config.ts` |
| `src/items.ts` | Item names, titles, descriptions, install notes and the Inth range |
| `src/build-registry.ts` | Turns the sources into one JSON file per item per style |
| `vendor/<base>` | Copies of the shadcn components the items import, used only for type-checking |

Every UI item ships three times, as `next-*`, `react-*` and
`tanstack-start-*`. The build writes the Next.js and TanStack Start copies
by pointing `@inth/react` imports at `@inth/nextjs` or `@inth/tanstack-start`.
Nothing else changes. Each framework has its own `inth-provider`, because
that's where the setups differ.

The `inth-provider` item installs `components/inth/inth-provider.tsx`. Its
`InthProvider` wraps the SDK's `InthProvider`, imported as `InthSdkProvider`,
and renders the banner, the dialog and its trigger, the way shadcn's
`theme-provider` wraps `next-themes`. It depends on those items, so one
`shadcn add` installs them all.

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
- `registry/shared` and `registry/aria` must behave the same. A change to one
  needs the matching change in the other.
- The build derives dependencies from imports. Don't list them in
  `src/items.ts`.

When an item starts using a hook or prop from a newer Inth release, raise
`inthRange` in `src/items.ts`.

Preferences are blocking by default. On every base, an outside click leaves
blocking preferences open, and Escape and the close button close them.

`presentation.preferences.blocking: false` differs by base, because shadcn's
components don't expose all of it. The dialog and sheet pass
`modal={dialog.blocking}`, and an outside click closes them:

- Radix drops the overlay, the focus trap and the scroll lock.
- Base UI drops the focus trap and the scroll lock. shadcn's `DialogContent`
  and `SheetContent` still render the backdrop.
- React Aria's `Modal` is always modal, so the setting only lets an outside
  click close it.

## Commands

Run these from `apps/shadcn-registry`. `check-types` and `fixtures` need the
framework packages built, so run `pnpm sdk:build` from the repo root first.

```bash
bun run build         # write dist/r for https://inth.com/r
bun run check-types   # each base against its vendored components, plus each framework's copies
bun run test          # build output: names, dependency links, imports, install paths
bun run lint
bun run fixtures      # real shadcn projects, see below
```

`fixtures` scaffolds a shadcn project for each framework and base with
`shadcn init`, serves the registry from memory, runs `shadcn add` for every
item, declares one marketing vendor, and type-checks the result. It packs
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
through it in Chromium. The run accepts, rejects and saves through the
banner, dialog, sheet, trigger and gate, and checks that the choice
survives a reload. It checks that the vendor's switch stays disabled while
Marketing is off, turns it off once Marketing is on, and checks where the
"Consent by" links on the banner, dialog and sheet point. For Next.js and
TanStack Start it also checks that the server HTML has the banner on a
first visit and not after a choice. The projects talk to the demo backend,
so `--browser` needs network access. Install Chromium once first:

```bash
bunx playwright@1.61.1 install chromium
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

The items pin their `@inth/*` framework package at `^1.0.0`, the first
release with the headless hooks they use. When you raise `inthRange`,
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
