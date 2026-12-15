# Published SDK journeys

Use Node 24 from the repository root. Install the workspace and Chromium once.

```sh
pnpm install --frozen-lockfile
pnpm --dir scripts exec playwright install --only-shell chromium
node scripts/journeys/run.ts nextjs docs latest
node scripts/journeys/run.ts astro cli latest
```

Choose `nextjs` or `astro`, then `docs` or `cli`. The optional third argument
selects an exact SDK version or `latest`. The CLI has its own release cycle.
The CLI path always installs `@inth/cli@latest` and records `versions.cli`.

To exercise the failure path, run
`node scripts/journeys/run.ts nextjs docs latest --broken-doc`. The build
should pass, then the banner check should fail with exit code 1 and a
`failure.png` showing the missing banner.

Each invocation downloads an official starter and npm packages into a fresh
temporary directory. The docs path uses the installed package's Markdown
quickstart. The CLI path first checks the published CLI's framework detection
and quickstart link with `init --dry-run`. It never provisions a project or
starts a coding agent. Both paths apply the bundled code examples with the
local project URL. Next.js uses the App Router and Astro uses static output.

The production build talks to the acceptance fixture on loopback. Chromium
uses separate visitors for accept and reject. It checks recorded commands,
reloads after each choice and enables analytics from the rejected state.
Playwright serves the example analytics script in memory and blocks other
external browser requests. There is no hosted target or credential input.

## Evidence

The runner prints the evidence directory under `artifacts/journeys/`.
Each step prints `PASS` or `FAIL`, its name and elapsed milliseconds.
Parse the JSON following the single `JOURNEY_RESULT ` prefix. The same object
is in `journey-report.json` beside the screenshots.

Schema version 1 includes the framework, path, requested version, installed
versions, status, total and per-step milliseconds, decisions and screenshot
filenames. Each decision includes the analytics switch state and script
request count after reload. Failures include `failedStep` and `error`.
A local pass always has `target: "local"` and `hostedVerified: false`.
It provides no evidence about hosted recording or downstream analytics.

The workflow remains disabled unless a repository owner sets
`SDK_JOURNEYS_SYNTHETIC_VERIFIED` to `true` after verifying isolation.
Even then it can run only the local checks above.

Use manual dispatch for releases once the gate opens. The tag trigger covers
direct pushes of `sdk@*` tags. GitHub suppresses workflow triggers for tags
created by the release workflow with `GITHUB_TOKEN`.
