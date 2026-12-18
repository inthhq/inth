# CI and releases

The Inth CLI and the web, mobile, Go and Rust SDKs have independent checks and versions. GitHub Actions selects jobs by path. Vercel CI restores unchanged tasks from the Turborepo cache.

## Where checks run

Two systems run the checks.

- **Vercel CI** runs every task tagged `ci` in `turbo.json`, on each push. That covers the CLI documentation, lint, types and unit tests, the native CLI on Linux x64, all the SDK checks (lint, format, repository tooling tests, build and types, package and workspace tests, the browser integration groups), React Native and its compatibility matrix, and Android's JVM and Robolectric tests. Turborepo uses each task's inputs and upstream builds to decide whether to start a container. Tasks that prepare files for other jobs also declare the outputs to restore. `vercel.json` sets the install command, `tools/ci/vercel-ci/bootstrap.sh` (which runs `pnpm install --frozen-lockfile --trust-lockfile` in parallel with downloading Bun).
- **GitHub Actions** runs what Vercel CI cannot: the native CLI on macOS arm64, Windows x64 and Linux arm64 (on Depot outside `inthhq/inth`), and, on GitHub-hosted runners, Swift, the Android emulator suites, the release workflows and the small repository workflows. See [Runners](#runners). A release also runs the Vercel CI checks here; see [Releases](#releases).

The Vercel CI tasks that are not package scripts are root `ci:*` scripts in `package.json`, generated from `tools/ci/vercel-ci/ci.config.ts` via `pnpm ci:sync` and verified by `pnpm ci:check` (`//#ci:check`). They run `tools/ci/vercel-ci/run.ts`, which installs the system packages, browsers or JDK a task needs in the task's container (each download pinned by version and SHA-256), then runs the same commands the GitHub Actions job ran. The SDK package test groups (`ci:sdk-tests:core`, `ci:sdk-tests:react`, `ci:sdk-tests:frameworks`, `ci:sdk-tests:packages`) partition `SDK_TEST_GROUPS` (checked against `tools/ci/plan.ts`'s `fullPlan.sdkPackageTests`), while `ci:sdk-workspace-tests` and the browser tasks read `tools/ci/plan.ts`'s full plan. Each task has a hard 15-minute limit, so the example acceptance group runs as six tasks (`ci:browser:examples-1` to `-6`), starter smoke tests as two (`ci:browser:starters-1` to `-2`), Next.js compatibility cells as two (`ci:browser:compat-1` to `-2`), and the framework parity group as nine: `ci:browser:parity:rest`, and `ci:browser:parity:stories-1` to `-8`, which each compare one eighth of the paired Storybook stories (`PARITY_STORY_SHARD`).

The Ubuntu browser jobs share a `ci:playwright-deps` task. Playwright selects the Chromium libraries and fonts, and apt downloads them once. Each browser job checks the Ubuntu release, architecture, installed Playwright versions and SHA-256 digest of the archives. Apt resolves the local files against the worker's installed packages with mirrors, removals and downgrades disabled. Workers can reuse the same archives after unrelated package updates. Playwright verifies the installed libraries.

A missing or incompatible bundle falls back to Playwright's online installer. If a fresh download fails on all four attempts, the shared task fails and blocks its dependent jobs. Each job still downloads the Chromium shell for its own Playwright version. SDK test groups with no test cache misses skip browser setup.

Inspect a run with `vercel ci list`, `vercel ci inspect <run>` and `vercel ci logs <run> --failed`, each with `--scope inth`. Vercel CI is turned on for this repository; turn it off with `vercel ci disable --scope inth`.

### Local builds on Vercel CI

The browser checks serve Nuxt from `.output` and SvelteKit from its local build. On Vercel, Nuxt can write to `.vercel/output` and SvelteKit can try to install a hosting adapter. Turbo excludes `VERCEL` and `VERCEL_ENV` from the local example, benchmark and Tailwind matrix builds. The CI runner removes the same flags when a test builds a fixture directly. The Nuxt deployment fixtures still use `VERCEL` and `NITRO_PRESET` in their cache keys.

## How GitHub Actions selects checks

`.github/workflows/ci.yml` starts with a **Select checks** job that runs `tools/ci/plan.ts`. The planner lists the changed files against the pull request's base (or the previous tip on a push to `main`) and reads the pnpm workspace graph with `pnpm ls --recursive`. A changed file selects the workspace that owns it and every workspace that depends on that one. Run it locally:

```sh
CI_DIFF_BASE=origin/main node tools/ci/plan.ts   # route by the diff
node tools/ci/plan.ts                            # full run
CI_PRODUCTS=cli node tools/ci/plan.ts            # one product, as a release does
```

| Change | GitHub Actions jobs that run |
| --- | --- |
| `packages/cli/**`, `npm/**`, `docs/**`, `.tegami/*.md`, `install.sh`, root lint and test configs | Native CLI on macOS arm64, Windows x64 and Linux arm64 |
| `packages/swift/**`, root `Package.swift`, the `ios/` half of `packages/react-native`, its Codegen specs and manifest | Swift |
| `packages/native-protocol/**`, `examples/native/**` | Swift |
| `packages/go/**`, `.tegami/go/**`, `packages/sdk/docs/go/**`, `packages/server-protocol/**`, `tools/ci/go-candidate.py` | Go 1.26 and 1.27. Changes to `cases.json` also select Rust and Node. |
| `packages/rust/**`, `.tegami/rust/**` | Rust 1.89 and stable. Source CI requires the shared HTTP cases. The public mirror omits test directories, so release CI runs the remaining tests, doctests, offline example, package consumer and Cargo dry run. |
| `pnpm-lock.yaml` | Everything except the Native CLI jobs, which run only when the change alters what a CLI install resolves (see below) |
| `package.json`, `turbo.json`, `pnpm-workspace.yaml`, `.github/workflows/**`, `.github/actions/**`, `tools/ci/**`, `patches/**`, any file the planner does not know | Everything |

A lockfile change runs the Native CLI jobs only when it changes what a CLI install resolves: the root, `packages/cli` and `npm/*` importers and every package they reach, by name, version, integrity and patch (`extractCliLockfileInputs` in `tools/ci/cli-cache-key.ts`). Peer dependencies are not followed, so a new Next.js in an SDK workspace that pnpm also resolves as an optional peer of a CLI dev tool does not count. A bump that moves a package the CLI also installs does. **Select checks** reads the base commit's lockfile from a sparse checkout; if that checkout fails, it runs the Native CLI jobs.

The planner still computes the SDK, React Native and Android selections. On pull requests and pushes, `ci.yml` does not use them; the Vercel CI tasks read the full plan instead. A release run uses them for its release-only jobs.

**Select checks** skips the entire **Native CLI** matrix before GitHub allocates runners when a change needs no CLI work. On pull requests, `tools/ci/cli-cache-key.ts` hashes `packages/cli/**`, `npm/**`, `docs/**`, `patches/**`, `.node-version` and the CLI's lockfile dependencies. A match restores the verified `packages/cli/artifacts/*.tgz` for that platform. Pushes to `main`, releases and manual runs always build the package.

**CI result** runs last on every run that is not cancelled. A newer push cancels the run in progress, and that run then reports no result; the newer run reports it. It requires a successful plan with an explicit CLI decision. The native matrix must pass when selected and be skipped otherwise. Every other `ci.yml` job must pass or be skipped. The release-only jobs count as not selected on pull requests and pushes. It does not cover Vercel CI, which reports its own status on the commit.

## Runners

Depot bills the **Native CLI** jobs on `depot-macos-15`, `depot-windows-2025-4` and `depot-ubuntu-24.04-arm-4`. In the public repository `inthhq/inth`, these jobs use GitHub-hosted `macos-15`, `windows-2025` and `ubuntu-24.04-arm`. GitHub-hosted minutes are free there, forks can use those runners and releases need them for trusted publishing. The version planner and version updates run on Depot.

Other jobs use GitHub-hosted runners on `ubuntu-24.04`, `macos-15` (macOS signing in the CLI release) and `xcode-27` (Swift, which also generates and validates CycloneDX 1.7 SBOMs for `InthCore`, `InthApple` and `InthConsentUI`). Vercel CI provides Linux x64 containers without KVM. These jobs need other runners.

- The native CLI on macOS, Windows and Linux arm64 needs those operating systems and architectures.
- Swift needs macOS and Xcode.
- `android-emulator.yml` and `android-posthog-live.yml` boot an Android emulator, which needs KVM. GitHub's `ubuntu-24.04` has it.
- The release workflows publish with npm trusted publishing, which works only on GitHub-hosted runners.
- `e2e.yml` runs only by hand, and Vercel CI runs only on pushes.
- **Select checks**, **CI result** and the small workflows (`draft-prs.yml`, `actions-security.yml`, `validation.yml`) gate or maintain the GitHub side.

The GitHub Actions budget covers GitHub-hosted jobs and artifacts. Depot and Vercel CI bill separately. An Actions budget block can leave Vercel CI running on the same commit. When the Actions budget runs out, GitHub blocks new hosted jobs and may also block artifact uploads. Steps that save logs, screenshots and reports use `continue-on-error: true` so an upload failure cannot turn a passing test red. The native CLI package upload is allowed to fail only on pull requests, because the release workflow needs it. The APKs that a build job hands to an emulator job are kept for 1 day. After that, **Re-run failed jobs** cannot download them; use **Re-run all jobs**, which builds them again.

Most dependency caches are limited to pull requests. The keys we set start with `pr-<number>`. Depot shares its cache across branches, so runs on `main` and releases must avoid restoring entries a pull request could write. Only pull requests restore verified CLI packages.

GitHub scopes caches by branch. A pull request’s entries never reach `main`. Three jobs use that isolation to share work across runs.

- The scriptc compiler cache in the **Native CLI** jobs. On GitHub-hosted runners every run restores it, main and releases included. On Depot, whose cache has no branch scope, only pull requests restore it, and `main` builds from cold. Only pushes to `main` save it, once per change to the CLI inputs, because the repository's caches sit at GitHub's 10 GB limit and the cache with the test fixtures is about 650 MB per platform. On GitHub-hosted runners each save starts from the entry before it.
- The native Android build in `android-emulator.yml`. A successful push to `main` builds from scratch and can seed a cache of Gradle dependencies, compiled scripts, transforms and task outputs. Pull requests can restore that cache or their own entries and save on a miss. Gradle checks each task’s inputs before reusing its outputs. Manual builds start clean.
- The Expo build jobs in `android-emulator.yml`, which run only on `main` and by hand. They restore and save the NDK, Gradle's dependencies and Gradle's local build cache, one entry per cell for each change to the dependency files. Each cell also caches its built APK under the apps fingerprint (see below).

The Android emulator suites in `android-emulator.yml` build every app and test APK in a build job first and hand it over as an artifact, so the emulator jobs only boot, install and run. The RN and Expo journey scripts take `INTH_APP_E2E_PHASE=build` or `run` for this split; unset, they still do both. The Android libraries the Expo apps build against are published to a staging repository once per run, by the **Stage the Android libraries** job, and every Expo cell downloads it (`INTH_ANDROID_STAGED=1`). GitHub's runners for a private repository have 2 CPUs and 8 GB of memory, so the Expo build runs Gradle without a daemon, compiles Kotlin inside the Gradle process instead of a second JVM, and raises metaspace to 1.5 GiB. Before, it peaked above 8 GB, swapped, and hung until the job's timeout. The native suites run through `scripts/ci-android-instrument.py`, which does what `connectedAndroidTest` does with prebuilt APKs and writes a JUnit report.

### Android emulator checks

Pull requests run the native kernel and consent demo. CI builds only the APKs each selected suite needs. Both suites share one device when both run. Pushes to `main` also run the Expo fixture, Expo 55 and Expo 57. A newer push can replace a waiting push, so a burst of merges builds the Expo apps once. Manual runs test every suite on fresh devices.

`scripts/ci-android-fingerprint.py` hashes the Git tree entries each suite reads. A change to the kernel tests runs the kernel again. A change to the demo or Compose UI runs the demo again. Shared Android code, Gradle configuration and test infrastructure affect both. Add new inputs to the script and to the workflow's pull request filter. The plan checks the filter against the input paths and the exclusions for iOS, Markdown, CSS and JavaScript tests.

Each passing suite saves a marker in the Actions cache. A pull request can see its own markers and those of its base. For internal pull requests in a private repository, `scripts/ci-android-reuse.py` also looks for earlier runs with the exact fingerprint. It reads cache keys to find candidates, then checks the repository, workflow, run attempt, job and named test step through the Actions API. It never downloads another pull request's cache or APK. Failed, skipped or unverifiable results leave the suite selected. Identical requests queue the emulator job before GitHub assigns a runner. The job checks again for passes that finished during the build or queue. The job summaries show each decision.

A Gradle cache hit never counts as a passing test. A change to the test driver still runs the affected suites with newly assembled APKs.

The runner checks for 10 GiB free before restoring the API 36 SDK and again before creating the device. It removes unused toolchains only until it has enough space. Each emulator job restores the SDK and system image and starts with a fresh device.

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
| Go | `release-go.yml` | Go jobs and a clean module install | Go module proxy | `packages/go/v<version>` | Manual after approval |
| Rust | `release-rust.yml` | Rust jobs and a clean crate install | crates.io | `rust@<version>` | Manual after approval |

The release workflows run only in the public `inthhq/inth` repository. Each calls `ci.yml` with its product and `release: true` to verify before it publishes. Vercel CI does not run for a workflow call, and its output is not a GitHub artifact, so `release: true` turns on the jobs Vercel CI covers, on GitHub-hosted runners: Documentation, lint, types and unit tests, the SDK jobs, React Native and its compatibility matrix, and Android. It also adds Linux x64 to the **Native CLI** matrix, whose job uploads the `inth-Linux-X64` package that `release.yml` publishes. The planner selects which of these jobs a release runs from its `products`, as before Vercel CI. Pull requests and pushes never set `release`, so they skip those jobs. To run a release's checks without releasing, run CI by hand with `release` checked and the product in `products`.

**Version Packages** checks the latest `main` when a queued run starts and uses the same commit for every selected product. For each product with pending notes it compares `main` with the base of the open Tegami pull request. It skips the install and push only when the bot draft consumed all current notes, wrote its publish lock, still merges cleanly, and no release input or generated file changed. A missing or unverifiable draft triggers a fresh version run. Manual dispatch refreshes every product with pending notes.

Most pushes to `main` only open or update the CLI's version pull request, so `release.yml` first asks Tegami for the publish status (`node packages/cli/scripts/tegami.ts status`). Only `pending` publishes, and only then does it call `ci.yml` and sign the macOS package; any other status skips straight to versioning. The status reads the release tags, so its checkout needs full history. The status, release and **Native CLI** jobs install `@inth/cli`, its workspace dependencies and the root tools. Native jobs still run both the test fixtures and package checks wherever `packages/cli/test` is present.

SwiftPM resolves the root `Package.swift` from plain semver tags such as `1.2.3`. Only the Swift line may create those, so every other product uses a prefixed tag.

`release.yml` keeps its file name because npm trusted publishing for `@inth/cli` names it (`packages/cli/scripts/tegami.ts`). Renaming the file makes npm reject the publish. `release-sdk.yml` keeps its name for the same reason (`tools/ci/sdk-release.ts`).

The following guards apply to the web and mobile workflows. Each verifies its product, then `tools/ci/release-guard.ts` stops the publish job. The guard refuses while the product's repository variable (`SDK_RELEASE_ENABLED`, `REACT_NATIVE_RELEASE_ENABLED`, `SWIFT_RELEASE_ENABLED`, `ANDROID_RELEASE_ENABLED`) is not `true`. It also refuses any `c15t`, `@c15t/*` or `com.c15t` artifact, even with the variable set. Every product now carries Inth names.

Tegami publishes the SDK line with npm trusted publishing. [.tegami/sdk/README.md](../.tegami/sdk/README.md) covers connecting trusted publishing, creating the `npm-sdk` environment and turning the line on. The other three publish steps are placeholders that fail. To turn one on: wire its publish step, give that job the permissions it needs, put its credentials in a protected environment, then set the variable.

`release-sdk.yml` first asks Tegami for the publish status (`node tools/ci/sdk-release.ts status`). Only `pending` publishes, and only then does it build and pack the SDK; any other status only versions. It packs and publishes with `pnpm_config_ignore_scripts`, because its build step already ran everything each package's `prepack` would. The tarballs come out the same, and the pack checks cover the entry points `prepack` verifies.

### Version the Go and Rust SDKs

Run `pnpm tegami:go` or `pnpm tegami:rust` in the source checkout. Each change needs a heading, a description and an explicit bump. Go notes live in `.tegami/go/` and use `"go:github.com/inthhq/inth/packages/go"` under `packages`. Rust notes live in `.tegami/rust/` and use `"cargo:inth"`.

Merge the change and its note. Review and merge the corresponding **Version Packages (go)** or **Version Packages (rust)** PR. The new publish lock triggers **Mirror Public**. Check that the mirror has reached `inthhq/inth` before dispatching a release. Each initial minor note produces 0.1.0. Keep the generated lock in Git after publishing. Subsequent drafts use the last version and check its publication status.

On public `main`, run **Release Go SDK** or **Release Rust SDK** with the reviewed version, such as `0.1.0`, and leave the mode at `verify`. Both workflows check the SDK and its Tegami lock without publishing. Hold further changes to that SDK between merging its version PR and publishing. Tegami waits for the pending version before drafting another one, and verification refuses unversioned changes. If a later change reaches the mirror first, revert that change and its note together, then reapply them after publication. Restrict the `go-sdk` and `crates-io` GitHub environments to the `main` branch. Only enable the relevant release after approval.

### Publish the Rust crate

1. Run `pnpm tegami:rust check-name`. A 404 means crates.io has no listing for `inth`. Only a successful upload secures the name. Publish the real SDK on the first run.
2. For that first upload, use a crates.io account with a verified email and create a short-lived API token with permission to publish a new crate. Store it as `CRATES_IO_FIRST_PUBLISH_TOKEN` in the `crates-io` environment. Set `RUST_RELEASE_ENABLED` to `true` and run **Release Rust SDK** in `claim` mode. The workflow checks availability again before upload.
3. Revoke the token and remove the secret. Confirm ownership with `cargo owner --list inth` and add the team's maintainers. Verify a clean `cargo add inth@=0.1.0` install and check the release tag.
4. In the crate's [trusted publishing settings](https://crates.io/docs/trusted-publishing), configure GitHub repository `inthhq/inth`, workflow `release-rust.yml` and environment `crates-io`. Use `publish` mode for subsequent versions. If the upload succeeded but tagging failed, check ownership and retry the same commit using trusted publishing. Never reuse a version for different code.

### Prepare a Go release

1. Review the module version. Tegami updates `Version` and the pinned install commands together. The candidate check reads the version from `client.go`. Write release notes covering the Go support window, API changes, migration steps and the worker example. Review those notes with the code.
2. In the repository root run `python3 tools/ci/go-candidate.py --version v0.1.0` with the candidate version. Use `--proxy <new-directory>` to keep a disposable file proxy for clean developer and agent trials. The check applies mirror exclusions, installs in a fresh consumer and turns off downloads before testing examples, bundled guides and the protocol. Never use the trial's checksum settings for a public install.
3. Review the public mirror commit. Check its diff, license, guides, examples, module path, version header and passing Go matrix. Repeat the candidate check on that commit. Confirm the developer and agent trials pass. After explicit release approval, set `GO_RELEASE_ENABLED` to `true` and run **Release Go SDK** in `publish` mode on that commit. Tegami publishes the reviewed notes and the module tag, for example `packages/go/v0.1.0`. This release does not change npm or mobile versions.
4. In a new module with an empty cache, `GOWORK=off`, the public Go proxy and checksum verification enabled, run the pinned quickstart and check `go list -m -json github.com/inthhq/inth/packages/go`. Verify the tag, checksum, package docs, worker output and catalog entry before enabling public installation links.
5. Never move or delete a published tag. Correct a mistake with a new patch version. For an unusable release, include a documented `retract` directive for the affected version in the next release's `go.mod` and verify it with `go list -m -u -retracted`.

## Secrets and variables

| Name | Kind | Used by | Without it |
| --- | --- | --- | --- |
| `GO_RELEASE_ENABLED`, `RUST_RELEASE_ENABLED` | Repository variables | Go and Rust publishing in the `go-sdk` and `crates-io` environments | Only verification runs successfully |
| `CRATES_IO_FIRST_PUBLISH_TOKEN` | Temporary secret in `crates-io` | First Rust release in `claim` mode | The first upload stops |
| crates.io trusted publisher | Crate settings for `release-rust.yml` and `crates-io` | Subsequent Rust releases in `publish` mode | Token exchange fails |
| `MACOS_CERTIFICATE`, `MACOS_CERTIFICATE_PASSWORD` | Secrets in the `macos-signing` environment | CLI release, macOS signing | The CLI release fails at signing, as before |
| `SDK_RELEASE_ENABLED`, `REACT_NATIVE_RELEASE_ENABLED`, `SWIFT_RELEASE_ENABLED`, `ANDROID_RELEASE_ENABLED` | Repository variables | The disabled release workflows | The release refuses to publish |
| npm trusted publishers for the SDK packages, and the `npm-sdk` environment they name, limited to `main` | npm settings; repository environments | `release-sdk.yml` | npm rejects the publish |
| npm trusted publisher for the React Native package | npm settings | `release-react-native.yml` | Not wired yet |
| Maven Central user token and a GPG signing key and password | Secrets | `release-android.yml` | Not wired yet |
| `POSTHOG_E2E_PROJECT_KEY` | Secret in the `posthog-live` environment, whose deployment branches are limited to `main` | `android-posthog-live.yml` | The job prints a notice and skips |

No CI job needs Apple signing. The Swift job builds and tests SwiftPM targets only.
