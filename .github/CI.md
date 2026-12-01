# CI and releases

This repository ships three products: the Inth CLI, the web SDK and the mobile SDKs (React Native, Swift and Android). Pull requests run only the checks their files need. Each product releases from its own workflow, with its own checks and versions.

## How checks are selected

`.github/workflows/ci.yml` starts with a **Select checks** job that runs `tools/ci/plan.ts`. The planner lists the changed files against the pull request's base (or the previous tip on a push to `main`) and reads the pnpm workspace graph with `pnpm ls --recursive`. A changed file selects the workspace that owns it and every workspace that depends on that one. Run it locally:

```sh
CI_DIFF_BASE=origin/main node tools/ci/plan.ts   # route by the diff
node tools/ci/plan.ts                            # full run
CI_PRODUCTS=cli node tools/ci/plan.ts            # one product, as a release does
```

| Change | Jobs that run |
| --- | --- |
| `packages/cli/**`, `npm/**`, `docs/**`, `.tegami/**`, `install.sh`, root lint and test configs | CLI: Documentation; Lint, types, and unit tests; Native CLI on four platforms |
| `packages/sdk/**` | SDK lint and format, SDK repository tooling tests, SDK build and types, SDK package tests, SDK workspace tests, and the browser integration groups. Only the changed packages and their dependents build and test. |
| `apps/**`, `examples/**`, `benchmarks/**`, `internals/**`, `scripts/**` | The same SDK jobs, for the changed workspaces and their dependents |
| `packages/react-native/**` and the React Native fixtures | React Native and the React Native compatibility matrix, plus the SDK lint and format jobs. Its `ios/` half also runs Swift, its `android/` half also runs Android, and its Codegen specs and manifest run both. |
| `packages/swift/**`, root `Package.swift` | Swift, plus SDK lint and format |
| `packages/android/**` | Android, plus SDK lint and format |
| `packages/native-protocol/**`, `examples/native/**` | React Native, Swift and Android, and all SDK package tests, because the web packages read the shared fixtures |
| Markdown in the SDK or mobile trees | SDK lint and format only |
| `pnpm-lock.yaml`, `package.json`, `turbo.json`, `pnpm-workspace.yaml`, `.github/workflows/**`, `.github/actions/**`, `tools/ci/**`, `patches/**`, any file the planner does not know | Everything |

The browser integration groups come from c15t's planner (`tools/ci/browser-groups.ts`) and run through `scripts/ci-browser.ts`: example acceptance, starter smoke tests, Next.js compatibility cells, framework parity across the Storybooks, SSR journeys and CSS compatibility. A group runs when a fixture, starter, Storybook or bench it covers is selected.

The React Native compatibility matrix packs `@inth/react-native` and installs it in a fresh app for each React Native and Expo release in `scripts/mobile-compatibility.json`, then checks types, Codegen and Expo prebuild.

A web SDK change never runs the mobile jobs, even when it reaches `@inth/react-native` through `@inth/sdk/engine` or `@inth/sdk/iab`. The planner lists those workspaces as `mobileReached` in the job summary. The React Native release runs their checks before it publishes.

The six CLI jobs are required checks on `main` under their exact names. They always run. When a change has no CLI work, each one prints a line and reports success, so a required check never waits forever. On pull requests, the **Native CLI** jobs also hash CLI-only inputs (`tools/ci/cli-cache-key.ts`: `packages/cli/**`, `npm/**`, `docs/**`, `patches/**`, `.node-version`, and `@inth/cli` / `@scriptc/*` entries in `pnpm-lock.yaml`) and restore the verified `packages/cli/artifacts/*.tgz` from the Actions cache when nothing in the CLI changed; `main` pushes, releases (`workflow_call`), and manual runs always build fresh.

**CI result** runs last, every time. It passes only when **Select checks** passed and every other job passed or was not selected. Requiring **CI result** alone in the `main` ruleset covers all products, and lets the CLI jobs drop their always-run steps later.

## Runners

Depot runs the CI jobs. The CLI jobs use `depot-ubuntu-24.04-4`, `depot-ubuntu-24.04-arm-4`, `depot-windows-2025-4` and `depot-macos-15`; they used Blacksmith until its GitHub app was removed from the organization. The SDK and mobile jobs, the Android emulator failure report, and the small workflows use `depot-ubuntu-24.04`, and Swift uses `depot-macos-26`. Depot bills us directly, so these jobs do not count against the organization's GitHub Actions budget. Three kinds of job stay on GitHub-hosted runners: the release workflows, because npm trusted publishing works only on GitHub-hosted runners; the jobs that boot an Android emulator; and the emulator plan job, which must read the passed-suite markers from the same GitHub Actions cache those jobs write to (a Depot runner reads Depot Cache). These still use the GitHub Actions budget. When that budget runs out, GitHub does not start them, and they fail after a few seconds with "The job was not started because an Actions budget is preventing further use". Artifacts are different: `actions/upload-artifact` stores files in GitHub on every runner, Depot included, and that storage uses the same budget. When it runs out, uploads fail with "Artifact storage quota has been hit". So the steps that save evidence (coverage, logs, screenshots, reports) have `continue-on-error: true`, and a test that passed does not fail because its evidence was not saved. The native CLI package upload is allowed to fail only on pull requests, because the release workflow needs it. The APKs that a build job hands to an emulator job are kept for 1 day. After that, **Re-run failed jobs** cannot download them; use **Re-run all jobs**, which builds them again. Depot Cache is shared by every branch of the repository, unlike the GitHub Actions cache. A pull request also runs its own copy of the workflows and of `setup-sdk`, so it can write any cache key, and a key prefix cannot keep its entries away from `main`. So jobs on Depot use caches (Turbo, the pnpm store, the bun and Zig setup caches, Playwright, SwiftPM, Gradle, Robolectric and the NDK) only on pull requests; the ones whose key we set start with `pr-<number>`. The CLI package cache was already restored only on pull requests. Runs on `main`, releases and manual runs never restore a cache and build from scratch, which costs Depot minutes but nothing from the GitHub budget. One pull request could still write an entry that another pull request restores; that never reaches `main` or a release. The Turbo remote cache (`TURBO_TOKEN`) is separate and is also shared between pull requests and `main`. The Android emulator suites in `android-emulator.yml` need KVM. Depot turned off nested virtualization on its Linux runners in November 2026 (CVE-2026-99312), so the jobs that boot an emulator run on GitHub-hosted `ubuntu-24.04`, which has KVM. Every app and test APK builds first on Depot runners (`depot-ubuntu-24.04-8`, or `ubuntu-24.04` for pull requests from forks) and is handed over as an artifact, so the emulator jobs only boot, install and run. The RN and Expo journey scripts take `INTH_APP_E2E_PHASE=build` or `run` for this split; unset, they still do both. The native suites run through `scripts/ci-android-instrument.py`, which does what `connectedAndroidTest` does with prebuilt APKs and writes a JUnit report.

A suite runs only when its inputs changed since it last passed. `scripts/ci-android-fingerprint.py` lists each suite's inputs and hashes them; a passing suite saves a marker under that hash in the Actions cache, and the plan job skips a suite whose marker exists. Its summary says which suites ran. Scheduled and manual runs always run every suite. When a suite starts depending on a new path, add it to the fingerprint script; the plan job fails if the workflow's pull request path filter does not cover it. These checks are not covered by **CI result**, because they are not jobs in `ci.yml`. A failed main or nightly run opens an issue titled "Android emulator suites are failing on main", or comments on the open one. The manual live PostHog check in `.depot/workflows` still runs on Depot CI, which holds its secret, so it cannot boot an emulator until Depot restores nested virtualization.

## Releases

| Product | Workflow | Checks before publishing | Publishes to | Tags | State |
| --- | --- | --- | --- | --- | --- |
| CLI | `release.yml` (Release CLI) | CLI jobs only | npm, with trusted publishing | `inth@<version>` | Live |
| Web SDK | `release-sdk.yml` (Release SDK) | SDK jobs only | npm `alpha` dist-tag, with trusted publishing | `sdk@<version>` | Disabled until `SDK_RELEASE_ENABLED` is `true`, after the first publish by hand and trusted publishing setup |
| React Native | `release-react-native.yml` | React Native jobs | npm | `react-native@<version>` | Disabled |
| Swift | `release-swift.yml` | Swift jobs | Git tags read by SwiftPM | `<version>`, no prefix | Disabled |
| Android | `release-android.yml` | Android jobs | Maven Central | `android@<version>` | Disabled |

SwiftPM resolves the root `Package.swift` from plain semver tags such as `1.2.3`. Only the Swift line may create those, so every other product uses a prefixed tag.

`release.yml` keeps its file name because npm trusted publishing for `@inth/cli` names it (`packages/cli/scripts/tegami.ts`). Renaming the file makes npm reject the publish. `release-sdk.yml` keeps its name for the same reason (`tools/ci/sdk-release.ts`).

The four workflows other than the CLI's run by hand only. Each verifies its product, then `tools/ci/release-guard.ts` stops the publish job. The guard refuses while the product's repository variable (`SDK_RELEASE_ENABLED`, `REACT_NATIVE_RELEASE_ENABLED`, `SWIFT_RELEASE_ENABLED`, `ANDROID_RELEASE_ENABLED`) is not `true`. It also refuses any `c15t`, `@c15t/*` or `com.c15t` artifact, even with the variable set. Every product now carries Inth names.

Tegami publishes the SDK line with npm trusted publishing. [.tegami/sdk/README.md](../.tegami/sdk/README.md) covers the first publish by hand, trusted publishing setup and turning the line on. The other three publish steps are placeholders that fail. To turn one on: wire its publish step, give that job the permissions it needs, put its credentials in a protected environment, then set the variable.

## Secrets and variables

| Name | Kind | Used by | Without it |
| --- | --- | --- | --- |
| `MACOS_CERTIFICATE`, `MACOS_CERTIFICATE_PASSWORD` | Secrets in the `macos-signing` environment | CLI release, macOS signing | The CLI release fails at signing, as before |
| `SDK_RELEASE_ENABLED`, `REACT_NATIVE_RELEASE_ENABLED`, `SWIFT_RELEASE_ENABLED`, `ANDROID_RELEASE_ENABLED` | Repository variables | The disabled release workflows | The release refuses to publish |
| npm trusted publishers for the SDK packages, and the `npm-sdk` environment they name, limited to `main` | npm settings, after the first publish by hand; repository environments | `release-sdk.yml` | npm rejects the publish |
| npm trusted publisher for the React Native package | npm settings | `release-react-native.yml` | Not wired yet |
| Maven Central user token and a GPG signing key and password | Secrets | `release-android.yml` | Not wired yet |
| `POSTHOG_E2E_PROJECT_KEY` | Depot CI secret | `.depot/workflows/android-posthog-live.yml` | The job prints a notice and skips |
| `TURBO_TOKEN`, `TURBO_TEAM` | Repository secret and variable | `ci.yml` Turbo jobs (`check`, `sdk-*`, `react-native*`) | Falls back to the per-job `.turbo/cache` Actions cache |

No CI job needs Apple signing. The Swift job builds and tests SwiftPM targets only.
