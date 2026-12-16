# CI and releases

This repository ships three products: the Inth CLI, the web SDK and the mobile SDKs (React Native, Swift and Android). GitHub Actions runs only the jobs a change needs, and Vercel CI restores every task whose inputs did not change from the Turborepo cache. Each product releases from its own workflow, with its own checks and versions.

## Where checks run

Two systems run the checks.

- **Vercel CI** runs every task tagged `ci` in `turbo.json`, on each push. That covers the CLI documentation, lint, types and unit tests, the native CLI on Linux x64, all the SDK checks (lint, format, repository tooling tests, build and types, package and workspace tests, the browser integration groups), React Native and its compatibility matrix, and Android's JVM and Robolectric tests. Every `ci`-tagged task — including the root `//#ci:*` tasks — declares scoped `inputs`, `outputs: []`, and `dependsOn` for its upstream SDK, Storybook, or style-bench builds so Turborepo's remote cache skips booting containers on unchanged products and parallel shards never race to rebuild the same dependencies. `vercel.json` sets the install command, `tools/ci/vercel-ci/bootstrap.sh` (which runs `pnpm install --frozen-lockfile --trust-lockfile` in parallel with downloading Bun).
- **GitHub Actions** runs what Vercel CI cannot: the native CLI on macOS arm64, Windows x64 and Linux arm64 (on Depot outside `inthhq/inth`), and, on GitHub-hosted runners, Swift, the Android emulator suites, the release workflows and the small repository workflows. See [Runners](#runners). A release also runs the Vercel CI checks here; see [Releases](#releases).

The Vercel CI tasks that are not package scripts are root `ci:*` scripts in `package.json`, generated from `tools/ci/vercel-ci/ci.config.ts` via `pnpm ci:sync` and verified by `pnpm ci:check` (`//#ci:check`). They run `tools/ci/vercel-ci/run.ts`, which installs the system packages, browsers or JDK a task needs in the task's container (each download pinned by version and SHA-256), then runs the same commands the GitHub Actions job ran. The SDK package test groups (`ci:sdk-tests:core`, `ci:sdk-tests:react`, `ci:sdk-tests:frameworks`, `ci:sdk-tests:packages`) partition `SDK_TEST_GROUPS` (checked against `tools/ci/plan.ts`'s `fullPlan.sdkPackageTests`), while `ci:sdk-workspace-tests` and the browser tasks read `tools/ci/plan.ts`'s full plan. Each task has a hard 15-minute limit, so the example acceptance group runs as six tasks (`ci:browser:examples-1` to `-6`), starter smoke tests as two (`ci:browser:starters-1` to `-2`), Next.js compatibility cells as two (`ci:browser:compat-1` to `-2`), and the framework parity group as nine: `ci:browser:parity:rest`, and `ci:browser:parity:stories-1` to `-8`, which each compare one eighth of the paired Storybook stories (`PARITY_STORY_SHARD`).

Inspect a run with `vercel ci list`, `vercel ci inspect <run>` and `vercel ci logs <run> --failed`, each with `--scope inth`. Vercel CI is turned on for this repository; turn it off with `vercel ci disable --scope inth`.

## How GitHub Actions selects checks

`.github/workflows/ci.yml` starts with a **Select checks** job that runs `tools/ci/plan.ts`. The planner lists the changed files against the pull request's base (or the previous tip on a push to `main`) and reads the pnpm workspace graph with `pnpm ls --recursive`. A changed file selects the workspace that owns it and every workspace that depends on that one. Run it locally:

```sh
CI_DIFF_BASE=origin/main node tools/ci/plan.ts   # route by the diff
node tools/ci/plan.ts                            # full run
CI_PRODUCTS=cli node tools/ci/plan.ts            # one product, as a release does
```

| Change | GitHub Actions jobs that run |
| --- | --- |
| `packages/cli/**`, `npm/**`, `docs/**`, `.tegami/**` (except `.tegami/sdk/**` and `.tegami/react-native/**`), `install.sh`, root lint and test configs | Native CLI on macOS arm64, Windows x64 and Linux arm64 |
| `packages/swift/**`, root `Package.swift`, the `ios/` half of `packages/react-native`, its Codegen specs and manifest | Swift |
| `packages/native-protocol/**`, `examples/native/**` | Swift |
| `pnpm-lock.yaml` | Everything except the Native CLI jobs, which run only when the change alters what a CLI install resolves (see below) |
| `package.json`, `turbo.json`, `pnpm-workspace.yaml`, `.github/workflows/**`, `.github/actions/**`, `tools/ci/**`, `patches/**`, any file the planner does not know | Everything |

A lockfile change runs the Native CLI jobs only when it changes what a CLI install resolves: the root, `packages/cli` and `npm/*` importers and every package they reach, by name, version, integrity and patch (`extractCliLockfileInputs` in `tools/ci/cli-cache-key.ts`). Peer dependencies are not followed, so a new Next.js in an SDK workspace that pnpm also resolves as an optional peer of a CLI dev tool does not count. A bump that moves a package the CLI also installs does. **Select checks** reads the base commit's lockfile from a sparse checkout; if that checkout fails, it runs the Native CLI jobs.

The planner still computes the SDK, React Native and Android selections. On pull requests and pushes, `ci.yml` does not use them; the Vercel CI tasks read the full plan instead. A release run uses them for its release-only jobs.

The three **Native CLI** jobs always run. When a change has no CLI work, each one prints a line and reports success. On pull requests, they also hash CLI-only inputs (`tools/ci/cli-cache-key.ts`: `packages/cli/**`, `npm/**`, `docs/**`, `patches/**`, `.node-version`, and what a CLI install resolves from `pnpm-lock.yaml`) and restore the verified `packages/cli/artifacts/*.tgz` from the cache when nothing in the CLI changed; `main` pushes, releases (`workflow_call`), and manual runs always build fresh.

**CI result** runs last, every time. It passes only when **Select checks** passed and every other `ci.yml` job passed or was not selected. The release-only jobs count as not selected on pull requests and pushes. It does not cover Vercel CI, which reports its own status on the commit.

## Runners

The **Native CLI** jobs run on Depot (`depot-macos-15`, `depot-windows-2025-4`, `depot-ubuntu-24.04-arm-4`), which bills us directly instead of using the Actions budget. In `inthhq/inth` they run on GitHub-hosted `macos-15`, `windows-2025` and `ubuntu-24.04-arm` instead: a public repository's GitHub-hosted minutes are free, pull requests from forks get no Depot runner, and the release runs there need GitHub-hosted runners. Every other GitHub Actions job runs on a GitHub-hosted runner: `ubuntu-24.04`, `macos-15` (macOS signing in the CLI release) and `xcode-27` (Swift, which also generates and validates CycloneDX 1.7 SBOMs for `InthCore`, `InthApple` and `InthConsentUI`). None of these run on Vercel CI, which runs only Linux x64 containers with no KVM:

- The native CLI on macOS, Windows and Linux arm64 needs those operating systems and architectures.
- Swift needs macOS and Xcode.
- `android-emulator.yml` and `android-posthog-live.yml` boot an Android emulator, which needs KVM. GitHub's `ubuntu-24.04` has it.
- The release workflows publish with npm trusted publishing, which works only on GitHub-hosted runners.
- `e2e.yml` runs only by hand, and Vercel CI runs only on pushes.
- **Select checks**, **CI result** and the small workflows (`draft-prs.yml`, `actions-security.yml`, `validation.yml`) gate or maintain the GitHub side.

The GitHub-hosted jobs use the organization's GitHub Actions budget. When that budget runs out, GitHub does not start them, and they fail after a few seconds with "The job was not started because an Actions budget is preventing further use". Artifacts use the same budget: when it runs out, uploads fail with "Artifact storage quota has been hit". So the steps that save evidence (logs, screenshots, reports) have `continue-on-error: true`, and a test that passed does not fail because its evidence was not saved. The native CLI package upload is allowed to fail only on pull requests, because the release workflow needs it. The APKs that a build job hands to an emulator job are kept for 1 day. After that, **Re-run failed jobs** cannot download them; use **Re-run all jobs**, which builds them again.

Jobs use caches (the pnpm store, the bun and Zig setup caches, Playwright, SwiftPM, Gradle, Robolectric and the NDK) only on pull requests; the ones whose key we set start with `pr-<number>`. Runs on `main`, releases and manual runs never restore a cache and build from scratch. The rule dates from Depot, whose cache every branch of the repository shares. It still holds on GitHub: a pull request runs its own copy of the workflows and of `setup-sdk`, so it can write any cache key, and the rule keeps its entries away from `main` and releases. One pull request could still write an entry that another pull request restores. The CLI package cache was always restored only on pull requests.

Two kinds of job are exceptions, because GitHub scopes caches by branch: a pull request's entries never reach `main`, so what `main` restores, `main` saved.

- The scriptc compiler cache in the **Native CLI** jobs. On GitHub-hosted runners every run restores it, main and releases included. On Depot, whose cache has no branch scope, only pull requests restore it, and `main` builds from cold. Only pushes to `main` save it, once per change to the CLI inputs, because the repository's caches sit at GitHub's 10 GB limit and the cache with the test fixtures is about 650 MB per platform. On GitHub-hosted runners each save starts from the entry before it.
- The Expo build jobs in `android-emulator.yml`, which run only on `main` and by hand. They restore and save the NDK, Gradle's dependencies and Gradle's local build cache, one entry per cell for each change to the dependency files. Each cell also caches its built APK under the apps fingerprint (see below).

The Android emulator suites in `android-emulator.yml` build every app and test APK in a build job first and hand it over as an artifact, so the emulator jobs only boot, install and run. The RN and Expo journey scripts take `INTH_APP_E2E_PHASE=build` or `run` for this split; unset, they still do both. The Android libraries the Expo apps build against are published to a staging repository once per run, by the **Stage the Android libraries** job, and every Expo cell downloads it (`INTH_ANDROID_STAGED=1`). GitHub's runners for a private repository have 2 CPUs and 8 GB of memory, so the Expo build runs Gradle without a daemon, compiles Kotlin inside the Gradle process instead of a second JVM, and raises metaspace to 1.5 GiB. Before, it peaked above 8 GB, swapped, and hung until the job's timeout. The native suites run through `scripts/ci-android-instrument.py`, which does what `connectedAndroidTest` does with prebuilt APKs and writes a JUnit report.

### Android emulator checks

Pull requests run the native kernel and consent demo. CI builds only the APKs each selected suite needs. Both suites share one device when both run. Pushes to `main` also run the Expo fixture, Expo 55 and Expo 57. A newer push can replace a waiting push, so a burst of merges builds the Expo apps once. Manual runs test every suite on fresh devices.

`scripts/ci-android-fingerprint.py` hashes the Git tree entries each suite reads. A change to the kernel tests runs the kernel again. A change to the demo or Compose UI runs the demo again. Shared Android code, Gradle configuration and test infrastructure affect both. Add new inputs to the script and to the workflow's pull request filter. The plan checks the filter against the input paths and the exclusions for iOS, Markdown, CSS and JavaScript tests.

Each passing suite saves a marker in the Actions cache. A pull request can see its own markers and those of its base. For internal pull requests in a private repository, `scripts/ci-android-reuse.py` also looks for earlier runs with the exact fingerprint. It reads cache keys to find candidates, then checks the repository, workflow, run attempt, job and named test step through the Actions API. It never downloads another pull request's cache or APK. Failed, skipped or unverifiable results leave the suite selected. Identical requests queue the emulator job before GitHub assigns a runner. The job checks again for passes that finished during the build or queue. The job summaries show each decision.

Native builds on pull requests keep Gradle's task outputs in the same pull request cache as the dependencies. Gradle checks the inputs of each task on every build. A change to the test driver still runs the affected suites with newly assembled APKs. Main and manual builds never read this cache.

The runner checks for 10 GiB free before restoring the API 36 SDK and again before creating the device. It removes unused toolchains only until it has enough space. Every job that needs an emulator starts with a fresh device. Only the SDK and system image are cached.

Each Expo cell caches its APK under the apps fingerprint. If a journey fails, the next push can retry it without another build. Before the granted probe, the journey checks that Play services accepted the app's analytics grant and stayed connected through the button lookup. A service restart can trigger one relaunch before the probe. The verifier still requires the exact event and checks that refused traffic stays silent.

These jobs report separately from **CI result**. A failure on `main` opens or updates the issue titled "Android emulator suites are failing on main".

The release React Native journey (`internals/fixtures/react-native-bare/scripts/app-e2e.sh`), the manual screenshot job and the native tests of Android features that are not built yet (IAB screens and TC string, Retry after a refused save, the largest-text footer, app themes on the first layer) were removed in December 2026; issue #112 tracks bringing them back with those features.

The manual live PostHog check, `android-posthog-live.yml`, runs by hand on `main` only. Its key is a secret in the `posthog-live` environment; see [Secrets and variables](#secrets-and-variables).

## Releases

| Product | Workflow | Checks before publishing | Publishes to | Tags | State |
| --- | --- | --- | --- | --- | --- |
| CLI | `release.yml` (Release CLI) | CLI jobs only | npm, with trusted publishing | `inth@<version>` | Live |
| Web SDK | `release-sdk.yml` (Release SDK) | SDK jobs only | npm `latest` dist-tag, with trusted publishing | `sdk@<version>` | Disabled until `SDK_RELEASE_ENABLED` is `true` and trusted publishing is connected |
| React Native | `release-react-native.yml` | React Native jobs | npm | `react-native@<version>` | Disabled |
| Swift | SwiftPM mirror | Swift jobs | Git tags on `inthhq/inth-swift` read by SwiftPM | `<version>`, no prefix | Live |
| Android | `release-android.yml` | Android jobs | Maven Central | `android@<version>` | Disabled |

The release workflows run only in the public `inthhq/inth` repository. Each calls `ci.yml` with its product and `release: true` to verify before it publishes. Vercel CI does not run for a workflow call, and its output is not a GitHub artifact, so `release: true` turns on the jobs Vercel CI covers, on GitHub-hosted runners: Documentation, lint, types and unit tests, the SDK jobs, React Native and its compatibility matrix, and Android. It also adds Linux x64 to the **Native CLI** matrix, whose job uploads the `inth-Linux-X64` package that `release.yml` publishes. The planner selects which of these jobs a release runs from its `products`, as before Vercel CI. Pull requests and pushes never set `release`, so they skip those jobs. To run a release's checks without releasing, run CI by hand with `release` checked and the product in `products`.

Most pushes to `main` only open or update the CLI's version pull request, so `release.yml` first asks Tegami for the publish status (`node packages/cli/scripts/tegami.ts status`). Only `pending` publishes, and only then does it call `ci.yml` and sign the macOS package; any other status skips straight to versioning. The status reads the release tags, so its checkout needs full history. The status and release jobs install only `@inth/cli` and the root packages, as do the **Native CLI** jobs when `packages/cli/test` is absent and only the package checks run.

SwiftPM resolves the root `Package.swift` from plain semver tags such as `1.2.3`. Only the Swift line may create those, so every other product uses a prefixed tag.

`release.yml` keeps its file name because npm trusted publishing for `@inth/cli` names it (`packages/cli/scripts/tegami.ts`). Renaming the file makes npm reject the publish. `release-sdk.yml` keeps its name for the same reason (`tools/ci/sdk-release.ts`).

The four workflows other than the CLI's run by hand only. Each verifies its product, then `tools/ci/release-guard.ts` stops the publish job. The guard refuses while the product's repository variable (`SDK_RELEASE_ENABLED`, `REACT_NATIVE_RELEASE_ENABLED`, `SWIFT_RELEASE_ENABLED`, `ANDROID_RELEASE_ENABLED`) is not `true`. It also refuses any `c15t`, `@c15t/*` or `com.c15t` artifact, even with the variable set. Every product now carries Inth names.

Tegami publishes the SDK line with npm trusted publishing. [.tegami/sdk/README.md](../.tegami/sdk/README.md) covers connecting trusted publishing, creating the `npm-sdk` environment and turning the line on. The other three publish steps are placeholders that fail. To turn one on: wire its publish step, give that job the permissions it needs, put its credentials in a protected environment, then set the variable.

`release-sdk.yml` first asks Tegami for the publish status (`node tools/ci/sdk-release.ts status`). Only `pending` publishes, and only then does it build and pack the SDK; any other status only versions. It packs and publishes with `pnpm_config_ignore_scripts`, because its build step already ran everything each package's `prepack` would. The tarballs come out the same, and the pack checks cover the entry points `prepack` verifies.

## Secrets and variables

| Name | Kind | Used by | Without it |
| --- | --- | --- | --- |
| `MACOS_CERTIFICATE`, `MACOS_CERTIFICATE_PASSWORD` | Secrets in the `macos-signing` environment | CLI release, macOS signing | The CLI release fails at signing, as before |
| `SDK_RELEASE_ENABLED`, `REACT_NATIVE_RELEASE_ENABLED`, `SWIFT_RELEASE_ENABLED`, `ANDROID_RELEASE_ENABLED` | Repository variables | The disabled release workflows | The release refuses to publish |
| npm trusted publishers for the SDK packages, and the `npm-sdk` environment they name, limited to `main` | npm settings; repository environments | `release-sdk.yml` | npm rejects the publish |
| npm trusted publisher for the React Native package | npm settings | `release-react-native.yml` | Not wired yet |
| Maven Central user token and a GPG signing key and password | Secrets | `release-android.yml` | Not wired yet |
| `POSTHOG_E2E_PROJECT_KEY` | Secret in the `posthog-live` environment, whose deployment branches are limited to `main` | `android-posthog-live.yml` | The job prints a notice and skips |

No CI job needs Apple signing. The Swift job builds and tests SwiftPM targets only.
