---
packages:
  "group:sdk": patch
---

### Content blockers no longer stop a Svelte app's consent prompt from loading

Your bundler can name a shared file after any module in it. A Svelte app's build named one after the dialog's class map, `consent-dialog-<hash>.js`, and content blockers drop files with that name. The file held code the app needs to start, so the prompt never appeared for a visitor with a content blocker.

- The class maps for the dialog and the banner are now built as `panel` and `prompt`. Rebuild your app to get the new file names.
- The import paths stay the same: `@inth/sdk/ui/styles/components/consent-dialog` and `consent-banner`, with their `.css`, `.js`, `.node.js` and `.d.ts` forms.
- Class names and stylesheets are unchanged.
