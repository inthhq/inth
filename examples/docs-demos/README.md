# Docs demos

Live demos that the Inth docs site frames with `<SdkDemo name="..." />`.
Each demo is one page, built to `dist/<name>.html`.

The demos render the same files that the docs' code samples are generated
from (`apps/storybook-react/src/docs-recipes`), so a demo always runs the code
printed next to it.

Every demo resolves an EU opt-in policy in memory and uses no cookies,
storage or network. The docs frame them in a sandbox with an opaque origin,
where cookies and storage throw, and every reload starts a first visit.

## The page behind the demos

Each demo runs on Pigeonpost (`src/backdrop.tsx`), a made-up pigeon courier
in London with a **Privacy settings** link in its header. Its content stays
in the top half of the frame, so the banner never covers it. We picked it
over:

- A sample coffee shop (the Storybook recipe page): generic.
- An empty page with only a site name: the banner had nothing to sit on.
- A table of what each category runs: explains consent, but the banner
  covers it while settings are open.
- A news page whose map stays blocked until you allow Functionality: shows
  a real effect, but carries the most content to keep up.

## Add a demo

1. Add `<name>.html` and `src/<name>.tsx`. Call `mountDemo()` from
   `src/demo.tsx` with the component to show.
2. List it in `demos.json` with a title, a one-sentence description and the
   frame height in pixels (200 to 1200).
3. Put `<SdkDemo name="<name>" />` in a page under `packages/sdk/docs`.

The docs build fails if a page names a demo that `demos.json` does not list.

## Run locally

```sh
pnpm install
pnpm turbo run build --filter='@inth/example-docs-demos^...'
pnpm --dir examples/docs-demos dev
```

Open any `/<name>.html` that `demos.json` lists, such as `/banner.html`.
