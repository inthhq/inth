# CookieBench: c15t v3 and the Inth SDK on Next.js

A copy of [CookieBench](https://github.com/inthhq/cookiebench) at `1ee4b31`, cut down to its Next.js segment, with an Inth SDK fixture beside the c15t one. Use it to measure the Inth SDK in this checkout against c15t 3.0.0 under the same page, browser and backend.

It is its own pnpm workspace with its own lockfile. The root workspace and the SDK's format and lint checks skip it.

## What is here

| Path | What it is |
| --- | --- |
| `packages/` | CookieBench's runner, CLI, schema, analysis, database and fixture support, unchanged except as listed below |
| `benchmarks/with-c15t-nextjs/` | CookieBench's c15t 3.0.0 fixture |
| `benchmarks/with-inth-nextjs/` | The Inth fixture: the same page and Next.js 16.0.7, set up as the Next.js quickstart describes |
| `benchmarks/nextjs-c15t-vs-inth/run.json` | Both CMPs and one baseline in a single run, so their samples interleave on one machine |
| `benchmarks/nextjs-c15t-vs-inth/run-mobile.json` | The same on CookieBench's emulated mobile profile (390×844, 4× CPU, 150 ms latency, 200 KB/s), with load, accept and reject. Its load window is 10 s instead of 5 s, because the pages take 3 to 5 s to load on that link |
| `scripts/` | `pack-inth.ts`, `sandbox-run.ts` and `summarize.ts` |

## The mock backends

Neither fixture calls a hosted backend. Each starts its own mock on localhost for its build and its server, from `packages/fixture-support/src/mock-backend.ts`, with the same latency for both (0 ms unless you set `MOCK_BACKEND_LATENCY_MS`).

- **c15t** (port 4501) replays the manifest of the c15t fixture's production project, recorded in `with-c15t-nextjs/backend/manifest.json`, and acknowledges `/subjects` and `/sessions`.
- **Inth** (port 4502) runs `with-inth-nextjs/backend.ts`, which answers the schema 3 routes with the SDK's own policy engine from `@inth/sdk/testing`. Visitors from GB, the EEA or an unknown place get the European opt-in prompt, as on the c15t project.

Each fixture's proxy sends `x-vercel-ip-country: GB` to Next.js, as Vercel's edge would. The Inth server resolves a policy from its manifest only when it knows the visitor's territory, and asks `/init` otherwise.

## Run it

Pack the SDK from this checkout first, and again after every SDK change. The script builds `@inth/nextjs` and its dependencies, packs them into `vendor/inth/`, installs this workspace, and refreshes the lockfile and the run configurations. On a fresh checkout run it with `node`: `pnpm` checks the install before it runs a script, and the install needs the tarballs the script makes.

```sh
node scripts/pack-inth.ts
pnpm exec playwright install chromium
```

On this machine:

```sh
pnpm cookiebench run --config benchmarks/nextjs-c15t-vs-inth/run.json --scenario load --output artifacts/load.json
pnpm summarize artifacts/load.json
```

In Vercel Sandboxes, one per configuration, all at once. The default runs the c15t and Inth configurations side by side, each paired with its own baseline:

```sh
pnpm sandbox                                   # load, 15 samples and 3 warmups
pnpm sandbox --scenario accept
pnpm sandbox --config benchmarks/nextjs-c15t-vs-inth/run-mobile.json --scenario load --scenario accept --scenario reject
pnpm sandbox --config benchmarks/nextjs-c15t-vs-inth/run.json
```

It needs a Vercel CLI logged in with access to the `inth` team's `cookiebench` project. Results land in `artifacts/sandbox/<time>/` with a Markdown summary.

Separate sandboxes are separate machines. Compare their CMPs only through each one's difference from its own baseline. For a direct comparison, run `nextjs-c15t-vs-inth/run.json`, which measures both CMPs against one baseline on one machine.

## Changes from upstream

- `fixture-support`: adds `mock-backend.ts`, and `serve.ts --geo-country`.
- `with-c15t-nextjs`: points at the mock backend instead of `benchmarks-inth.inth.app`, sets `turbopack.root`, and records `controlled-local` as its backend.
- `pnpm-workspace.yaml`: keeps packages under `node_modules/.pnpm`, so Turbopack can read them, and installs `@inth/sdk` and `@inth/react` from `vendor/inth/`.

## Known differences between the fixtures

- On every page load the Inth browser code requests `GET /v1/consent/init` from the backend; c15t requests nothing until a save. At 0 ms mock latency this request costs almost nothing. Set `MOCK_BACKEND_LATENCY_MS` (or `pnpm sandbox --latency-ms 80`) to see what a real round trip adds.
- c15t posts a session report to `/sessions` from its server after each page. The Inth server reads its manifest once per process and then makes no backend request.
- c15t's preferences open a dialog; Inth's banner expands in place. The Inth adapter uses the banner's own controls.
- The Inth switch updates `aria-checked` a frame after a click, so its adapter clicks the switch instead of using Playwright's `check()`.
- Withdrawal reloads the page in both SDKs. CookieBench then verifies the result but cannot time it, so `withdraw` samples end incomplete for both.
- The Inth testing policy also offers a `functionality` category. The fixture reports only the two workload categories to CookieBench.
