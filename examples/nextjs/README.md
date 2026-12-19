# Next.js App Router

This example uses `@inth/nextjs` to resolve consent on the server and keep
PostHog blocked until the visitor allows analytics. Inth hosts the regional
policies and consent records.

For your own app, run `npx @inth/cli init` in the app directory and follow
the [Next.js quickstart](https://inth.com/docs/sdk/next/quickstart).

## 1. Run the example

Run these commands from the repository root. The example uses the demo
project in `.env`.

```sh
pnpm install
pnpm sdk:build
bun run --cwd examples/nextjs dev
```

## 2. Connect a test project

Set `NEXT_PUBLIC_INTH_PROJECT_URL` in `examples/nextjs/.env.local` to your
project's URL. Add the app's origin to trusted origins. Replace
`phc_your_project_key` in `inth.config.ts` with your PostHog test key
and restart Next.js.

`next.config.ts` bundles the policy with `withConsentManifest`. Rebuild
after policy changes. If the download fails, the server fetches the policy
at runtime. Set `INTH_ON_BUILD_ERROR=fail` to stop the build instead.

`app/layout.tsx` streams the page while `resolveConsent()` runs. You can
[use your own banner](https://inth.com/docs/sdk/next/headless#minimal-example)
inside the same `InthProvider`.

## 3. Check a withdrawal

The footer link appears when Inth manages consent and the active policy
offers settings or privacy rights. For this test, use an opt-in policy with
analytics settings and a generic privacy link. A link that names a right
exercises that right.

1. Open a private window and click **Accept All**. Check **Network** for
   a PostHog request.
2. Reopen settings from the footer. Turn off **Analytics** and save, or
   [use a standalone reject button](https://inth.com/docs/sdk/next/hooks#save-from-a-visitor-action).
3. Reload. PostHog should stay off. Check the project's
   [consent records](https://inth.com/docs/consent/guides/consent-records)
   for a grant and a withdrawal under the same subject and policy.
