# Cross-framework parity

The runner requires every core story in each configured React, Svelte, Vue, Angular, and Solid Storybook, and the subset Astro ships in the Astro Storybook (`ASTRO_CORE_STORIES` in `tests/parity.spec.ts`: Astro has no Consent Widget or Consent Gate component, and its dialog trigger and link differ from React's by design). Coverage is read from every indexed story, so a run of React against Astro alone still finds the React stories Astro lacks. A missing story or unavailable index fails discovery.

Capture starts after story rendering and interaction play finish. It includes tagged UI roots portaled into the document body, their complete descendant trees, the accessibility tree, computed styles, dialog evidence, and per-framework screenshots. JSON attachments retain each framework's capture for review.

The DOM comparison recognizes these specific implementation equivalents:

- Generated IDs resolve to the referenced element's canonical test ID. A reference to the wrong control or content remains different.
- React can hoist SDK stylesheets into the document head. Solid renders them beside each component. The runner skips a `style` tag only when its `data-inth-styles` value starts with `inth-` and its only other attribute, if any, is a nonce. Computed styles and geometry still include the effects of the sheet and its position in the DOM.
- Native headings match explicit heading roles at the same level.
- Native dialogs and a framework's separate Content/Positioner arrangement share a canonical dialog root. Only the known container wrapper is flattened; extra classes, attributes, roles, or text remain visible. Actual role, name, description, modal state, focus, visibility, positioned shell bounds, and card bounds are compared separately. A card with `tabindex="-1"` remains outside sequential keyboard navigation; the actual focused node is still checked.
- Known visible-state classes and overlay transition metadata do not determine equality. Computed opacity and visibility still do, including the product of every ancestor opacity on the actual card. Focus evidence includes the actual control role, name, relationships, and child path beneath its nearest test ID, so two untagged controls cannot collapse into one identity.
- Explicit direction and inherited direction agree only when the computed direction agrees. Known banner/dialog context markers carry the same information as their canonical test IDs.
- Hidden SVG labels and the built-in icon marker class are presentation metadata. SVG paths, view boxes, stroke/fill attributes, and actual size, position, computed paint, and transforms remain compared. Intrinsic dimensions can match CSS dimensions only at the same rendered bounds.
- Fixed trigger positions can use classes or inline coordinates when their actual bounds agree. Computed position and stacking order remain checked.
- Small switch variant classes can match the corresponding size attribute. Checked/disabled state remains in the DOM, and computed styles include the switch track and thumb.
- On an Angular page (one with an `[ng-version]` root), empty attributes named `inth…` are the attribute selectors Angular writes into the DOM: dash-case for components, such as `inth-consent-button=""`, and lowercased camelCase for directives, such as `inthconsentdialoglink=""`. They carry no state. The same attribute outside Angular, or with a value, remains compared.
- On an Astro page (one carrying the `data-inth-config` script or the `__inthAstroConfig` global it sets), the hooks Astro's client boot reads from its server-rendered markup are ignored by name: `data-inth-action`, `data-inth-dialog`, `data-inth-session`, `data-inth-visible`, `data-inth-default-label`, `data-inth-icon-class` and `data-inth-privacy-choices-link`. Its consent prompt's fixed id prefix `inth-banner` counts as the generated token React's `useId` puts in the same ids. Off an Astro page, or for any other attribute, the markup remains compared.
- A tagged root records whether it is inert, not whether it carries `inert` itself: a modal surface makes the siblings on its path to `<body>` inert, so which element carries it depends on where the framework portals the surface. Inside a root, `inert` remains compared as written.

Browser regressions cover incorrect dialog semantics, focus, visibility and geometry; wrong heading levels and ID references; changed SVG shape and position; substantive wrappers; and changed switch state or thumb styling. These rules do not permit blanket removal of attributes, classes, or descendants to make a failing story pass.

# Cross-framework comparisons

Cross-framework conformance for the Inth consent surfaces. It loads the
same story from every framework's Storybook and asserts they are the same
component, not just components with the same name.

React is the baseline. All six Storybooks preserve the original CSS color values during the build. Minifying the imported stylesheet rounds shadow opacity to 8-bit values, while the stylesheets that components insert at runtime keep the original precision. The order of those sheets would then affect the comparison.

## The checks

`tests/parity.spec.ts` — descriptive parity:

- **DOM** — normalized tree, with framework-specific class hashing and
  auto-generated ids stripped.
- **A11y** — the accessibility tree.
- **Computed style** — every declared property and CSS custom property on
  every `[data-testid]` element.
- **Screenshot** — a per-framework committed baseline, which catches
  regressions inside one framework. It is not a cross-framework diff.

`tests/visual-parity.spec.ts` — visual parity:

- **Geometry** — every `[data-testid]` slot's box (`x`, `y`, `width`,
  `height`), measured relative to the card it sits in, must match React
  within **1px**. Deterministic and image-free.

  This exists because the descriptive checks are blind to a whole class of
  drift. A `<h2 data-testid="consent-banner-title">` and a
  `<div role="heading" data-testid="consent-banner-title">` have the same
  normalized DOM, the same a11y node and the same declared CSS — and the
  `<h2>` carries the user agent's 13.28px block margins, making the banner
  card 26px taller. Nothing but a measurement sees that.

  Boxes are relative to the card, not the viewport, because each Storybook
  wraps stories differently; the absolute offset would only ever measure
  the wrapper. Repeated slots are indexed (`consent-banner-footer-sub-group`,
  `consent-banner-footer-sub-group[1]`), so a framework that groups its
  footer actions differently fails on the count.

- **Pixel backstop** — element screenshots of `consent-banner-card` and
  `consent-dialog-card`, compared to React with a per-channel tolerance of
  **12** and a mismatch budget of **0.5%** of pixels. Loose on
  antialiasing, which is never identical between two renderers; strict on
  size, where a mismatch fails outright. Failures attach the two
  screenshots and a diff image to the Playwright report.

  Font rasterisation is machine-specific, so the budget is calibrated for
  CI's pinned Chromium. Set `PARITY_SKIP_PIXEL=1` to skip it locally.

## The allowlist

`src/parity-allowlist.ts` records drift that is real, known, and not the
current branch's job to fix. Entries are keyed by check, framework, story
and slot, and every one carries a **required** reason — a link, an issue,
or the constraint that forces it. An entry with a vague reason is worse
than a red test, because it hides one without recording why.

`'*'` matches everything in a position. Prefer the narrowest key that
covers the drift, so an unrelated regression in the same story still
fails. A bare slot id matches every repeat index of that slot.

Nothing expires on its own, so the geometry check fails on any entry that
matched nothing during a run — delete a stale allowance rather than
leaving it to rot.

## Running it

Every Storybook has to be built and served first:

```sh
bun turbo run build --filter=@inth/storybook-react --filter=@inth/storybook-svelte \
  --filter=@inth/storybook-vue --filter=@inth/storybook-solid \
  --filter=@inth/storybook-astro --filter=@inth/storybook-angular

bunx http-server apps/storybook-react/storybook-static  --port 6006 --silent &
bunx http-server apps/storybook-svelte/storybook-static --port 6007 --silent &
bunx http-server apps/storybook-vue/storybook-static    --port 6008 --silent &
bunx http-server apps/storybook-solid/storybook-static  --port 6009 --silent &
bunx http-server apps/storybook-astro/storybook-static  --port 6010 --silent &
bunx http-server apps/storybook-angular/storybook-static --port 6011 --silent &

PARITY_FRAMEWORKS=react,svelte,vue,solid,astro,angular PARITY_SKIP_PIXEL=1 \
  bun run --cwd apps/parity-runner test:parity --ignore-snapshots
```

| Variable | Default |
| --- | --- |
| `REACT_STORYBOOK_URL` | `http://127.0.0.1:6006` |
| `SVELTE_STORYBOOK_URL` | `http://127.0.0.1:6007` |
| `VUE_STORYBOOK_URL` | `http://127.0.0.1:6008` |
| `SOLID_STORYBOOK_URL` | `http://127.0.0.1:6009` |
| `ASTRO_STORYBOOK_URL` | `http://127.0.0.1:6010` |
| `ANGULAR_STORYBOOK_URL` | `http://127.0.0.1:6011` |
| `PARITY_FRAMEWORKS` | `react,svelte,vue` (`react,svelte` in `tests/visual-parity.spec.ts`) |
| `PARITY_SKIP_PIXEL` | unset |
| `PARITY_DEBUG` | unset — prints the first DOM/a11y diff |

`--ignore-snapshots` skips the per-framework screenshot baselines in
`tests/parity.spec.ts-snapshots/`. CI always passes it, so there are no Linux
baselines and CI never reads these files: CI's visual checks are the live
React comparisons above. The committed baselines are macOS (`-darwin`) only,
a local lock on each framework's own rendering. Regenerate them on a Mac after
a visual change, deleting the old files first so renamed stories leave none
behind:

```sh
rm apps/parity-runner/tests/parity.spec.ts-snapshots/*.png
PARITY_FRAMEWORKS=react,svelte,vue \
  bun run --cwd apps/parity-runner test:update-snapshots -g "screenshot baselines"
```

## Pairing

Stories pair by stripping the `{FRAMEWORK}` segment from the Storybook
title, so `COMPONENTS - REACT/Core/Consent Banner` pairs with
`COMPONENTS - SVELTE/Core/Consent Banner`,
`COMPONENTS - ASTRO/Core/Consent Banner`,
`COMPONENTS - ANGULAR/Core/Consent Banner` and
`COMPONENTS - SOLID/Core/Consent Banner`. The rest of the title is part of
the key: rename a section in one Storybook and that framework silently
drops out of every comparison.

`Docs/` stories never pair. They render the recipe each adapter's docs
publish, and the adapters customize the banner differently: React with
compound parts, Vue and Svelte with slot classes. The shared plays in
`@inth/conformance/play/docs-recipes` check them in each Storybook's
`test-storybook` run instead.

## DevTools

Run just the DevTools comparisons:

```sh
PARITY_FRAMEWORKS=react,svelte,vue bun run --cwd apps/parity-runner test:parity devtools.spec.ts
```

This checks all seven tabs and the circular launcher at desktop and mobile
sizes, in light and dark mode. Astro ships no DevTools component, so this
comparison leaves Astro out even when `PARITY_FRAMEWORKS` names it. It compares the floating panel itself, including
its portaled content, through DOM, accessibility, computed styles, and exact
screenshots. It also rejects horizontal overflow and off-screen placement.

React is the reference for each browser run. Screenshots are attached to the
Playwright report, so no OS-specific baseline update is needed. These checks
still run when CI passes `--ignore-snapshots`. They detect differences between
frameworks, not a visual change shared by every framework. Revision counters,
generated instance IDs, and anonymized script IDs are normalized; event history
is cleared before comparison.

Storybook's `devtools` stories also run the shared consent/script interaction
contract in each framework. React has a separate story using the real TanStack
Devtools host, including host unmount/remount. That story is tested for behavior
and deliberately excluded from visual comparisons.

```sh
STORYBOOK_URL=http://127.0.0.1:6006 bun run --cwd apps/storybook-react test-storybook --includeTags devtools
```

DevTools uses explicit subtree DOM capture, including its untagged root and every descendant. The capture has a regression that changes an untagged control relationship, preventing an empty-string comparison from passing.
