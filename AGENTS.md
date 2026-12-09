<!--VITE PLUS START-->

# Using Vite+, the Unified Toolchain for the Web

This project is using Vite+, a unified toolchain built on top of Vite, Rolldown, Vitest, tsdown, Oxlint, Oxfmt, and Vite Task. Vite+ wraps runtime management, package management, and frontend tooling in a single global CLI called `vp`. Vite+ is distinct from Vite, and it invokes Vite through `vp dev` and `vp build`. Run `vp help` to print a list of commands and `vp <command> --help` for information about a specific command.

Docs are local at `node_modules/vite-plus/docs` or online at https://viteplus.dev/guide/.

## Built-in Commands vs Scripts

`vp <name>` runs a built-in command. `vp run <name>` runs a `package.json` script or a `vite.config.ts` task. Scripts cannot overwrite built-ins, so `vp dev` and `vp run dev` may do different things. Check `package.json` and `vite.config.ts` first, and run `vp run <name>` when the project defines a script or task with that name.

## Running Scripts

Run TypeScript and JavaScript files with `vpx <file>`, for example `vpx ./scripts/seed.ts --dry-run`. It handles enums, decorators, JSX, and tsconfig `paths`, so do not add `tsx` or `ts-node` to run scripts. `vpx --watch <file>` reruns the file when a file it uses changes, in place of `tsx watch`. `vp node <file>` runs plain Node.js.

## Tool Versions

Run `vp toolchain` to show versions and relationships in the active Vite+
release. Add a tool name to select part of the graph. For example, run
`vp toolchain vite`. Use `--global` to ignore the local `vite-plus` package. Use
`vp why <package>` to show the package-manager dependency graph.

## Review Checklist

- [ ] Run `vp install` after pulling remote changes and before getting started.
- [ ] Run `vp check` and `vp test` to format, lint, type check and test changes.
- [ ] Check if there are `vite.config.ts` tasks or `package.json` scripts necessary for validation, run via `vp run <script>`.
- [ ] If setup, runtime, or package-manager behavior looks wrong, run `vp env doctor` and include its output when asking for help.

<!--VITE PLUS END-->

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->

## CI & Caching

When editing `turbo.json`, `vercel.json`, `tools/ci/**`, `.github/workflows/**`,
`.github/actions/**`, or `package.json` scripts/dependencies, read the
`inth-ci-performance` skill (`.agents/skills/inth-ci-performance/SKILL.md`):

- Edit managed Vercel CI tasks in `tools/ci/vercel-ci/ci.config.ts`, then run
  `pnpm ci:sync` and `pnpm ci:check` (`//#ci:check` on Vercel CI). Never
  hand-edit generated `ci:*` entries in root `package.json` or `turbo.json`.
- Never add `"cache": false` to root (`//#...`) Vercel CI tasks; give them
  explicit `inputs`, `outputs: []`, and `dependsOn` for upstream builds so
  Vercel CI skips booting containers on cache hits and shards never race builds.
- Add `!$TURBO_ROOT$/<dir>/node_modules/**` to cross-package `$TURBO_ROOT$`
  input globs, and keep test files out of `#build` inputs.
- Register every new testable `packages/sdk/*` workspace in `SDK_TEST_GROUPS`
  (`tools/ci/vercel-ci/ci.config.ts`, enforced by `pnpm ci:check`), aim to keep
  individual CI tasks under ~3 minutes (Android Gradle/Robolectric is the main
  exception), and pass `--disable-dev-shm-usage` to multi-worker Playwright
  Chromium suites in CI containers (such as `apps/parity-runner/playwright.config.ts`).
- Verify hash counts and isolation locally with `turbo run ... --dry=json`
  before pushing.

## Releases

Public publishing runs on `inthhq/inth` (`release-sdk.yml`, `release.yml`,
`release-react-native.yml`, `release-swift.yml`, and `release-android.yml`),
which publish pending Tegami locks to npm with OIDC provenance and create the
release git tags and GitHub Releases there.

