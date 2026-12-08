# Inth GTM community template

`template.tpl` is the Inth CMP tag template for the Google Tag
Manager Community Template Gallery. It loads the `@inth/sdk` script-tag
build and forwards Inth's permissions to Google Consent Mode through the
existing `window.inth` queue.

The `googleTagManager` helper stays the recommended setup. The template exists
for the gallery listing and for sites that manage scripts only through GTM. See
the [Google Tag Manager docs](https://inth.com/docs/sdk/integrations/google-tag-manager#use-the-gtm-template-instead).

This directory is not in the package's `files`, so it is not published to npm.

## Test

```bash
bun run --cwd packages/sdk/browser test src/__tests__/gtm-template.test.ts \
	--coverage.enabled=false
```

The test runs the template's sandboxed code against the real `window.inth`
global, with GTM's APIs emulated and its permissions enforced. It also replays
the scenarios in the template's `___TESTS___` section. In GTM, open the
template in the editor and use the Tests tab to run those scenarios against
the real sandbox.

## Publish to the gallery

The gallery reads templates from a public GitHub repository with
`template.tpl`, `metadata.yaml` and a `LICENSE` at its root.
[`inthhq/inth-gtm-template`](https://github.com/inthhq/inth-gtm-template) is
that repository. Its `template.tpl` is not a plain copy of this one: it has its
own `___INFO___` (name, brand, logo and description) and `___NOTES___`, and it
requires a Project URL for every jsDelivr bundle. Do not copy this file over
it. Apply the changes from this directory to the gallery copy instead, and
follow the "Release a new version" steps in that repository's README. Merge
there with a merge commit, because `metadata.yaml` names the commit's SHA.

The template was first submitted from the
[standalone gallery](https://tagmanager.google.com/gallery/) through
⋮ (More actions) → Submit template. The gallery inside a GTM workspace has no
submit option.
