# React with Vite

This example uses `@inth/react` to hold PostHog until the visitor allows
analytics. Inth hosts the policy and records each choice.

For your own app, run `npx @inth/cli init` in the app directory and follow
the [React quickstart](https://inth.com/docs/sdk/react/quickstart).

## 1. Run the example

Run these commands from the repository root. The example uses the demo
project in `.env`.

```sh
pnpm install
pnpm sdk:build
bun run --cwd examples/react dev
```

## 2. Connect a test project

Set `VITE_INTH_PROJECT_URL` in `examples/react/.env.local` to your project's
URL. Add the app's origin to trusted origins. Replace `phc_your_project_key`
in `src/consent.tsx` with your PostHog test key and restart Vite.

`vite.config.ts` starts the policy request while the page loads.
`src/main.tsx` wraps the app in `Consent`. To [use your own banner](https://inth.com/docs/sdk/react/headless#minimal-example),
render it inside `InthProvider` in `src/consent.tsx`. Keep
`<ConsentBanner showPrompt={false} />` for settings and `PrivacyChoicesLink`
in the footer.

## 3. Check a refusal

The footer link appears when Inth manages consent and the active policy
offers settings or privacy rights. For this test, use an opt-in policy with
analytics settings and a generic privacy link. A link that names a right
exercises that right.

1. Open a private window and click **Reject All**. Reload and check that
   **Network** shows no requests to `posthog.com`.
2. In your project's [consent records](https://inth.com/docs/consent/guides/consent-records),
   match the refusal to your test time and policy.
3. Open settings from the footer. Enable **Analytics** and save. PostHog
   loads and the same subject now has a grant.
