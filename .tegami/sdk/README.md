# Publishing the SDK

`.github/workflows/release-sdk.yml` publishes the public `@inth` packages in `packages/sdk`: `@inth/sdk`, the nine framework packages built on it, and the server client `@inth/node`. They release apart from the CLI, with their own changelogs and publish lock in this folder. The Tegami config is `tools/ci/sdk-release.ts`.

The SDK packages share one version and publish to the `latest` dist-tag. Each public package sets `publishConfig.access` to `"public"` and omits `publishConfig.tag`.

The private `@inth/sdk-*` packages never publish. `@inth/sdk` copies their built files into `lib/`. They still take every version bump, because each build writes its version into the code `@inth/sdk` ships. The SDK sends that version to the backend in the `x-inth-version` header and the `v` parameter.

## Rehearse a publish

Use Node.js 24, the version `.node-version` pins, and Bun 1.3.11, which the SDK's build scripts run with. Build the packages, then pack them into a new folder:

```sh
pnpm install --frozen-lockfile
pnpm turbo run build build:docs --filter='./packages/sdk/*'
pnpm sdk:pack --out /tmp/inth-sdk-tarballs
```

`pnpm sdk:pack` packs each package with `pnpm pack`, which rewrites `workspace:` ranges as `pnpm publish` does. It checks each tarball's version, publish settings, repository, dependencies, files and imports, and exits with code 1 if a check fails. It publishes nothing. It numbers the tarballs in publish order, so each package comes after the ones it depends on.

## Turn on the workflow and publish 1.0.0

All eleven packages already exist on npm from the `0.0.0-alpha.0` publish, so trusted publishing can be connected directly without publishing `1.0.0` by hand. The `1.0.0` publish lock, manifests and changelogs are already written in this repository.

1. In the `inthhq/inth` repository settings, create the environment `npm-sdk`. Under **Deployment branches and tags**, allow `main` only.
2. Connect npm trusted publishing for all eleven packages (see [Connect trusted publishing](#connect-trusted-publishing)) on the same day you plan to run the release, because npm drops an unused trusted publisher after 48 hours.
3. Let the workflow publish:

   ```sh
   gh variable set SDK_RELEASE_ENABLED --body true --repo inthhq/inth
   ```

4. Run **Release SDK** from the Actions tab on `main`. Because `.tegami/sdk/publish-lock.yaml` has `1.0.0` pending, `pnpm tegami:sdk release` publishes all eleven packages to `latest` with provenance, creates and pushes `sdk@1.0.0`, and creates that GitHub release.

   If a run fails partway, use **Re-run failed jobs** on that run. It builds the same commit and skips the versions already on npm. A new run would build whatever `main` is by then.

## Release from CI

1. Add a changelog to this folder with `pnpm tegami:sdk`, or by hand as `.tegami/sdk/YYYY-MM-DD-description.md`:

   ```md
   ---
   packages:
     "group:sdk": patch
   ---

   ### Describe the change

   What changed for a site that uses the SDK.
   ```

2. Run **Release SDK** on `main`. Tegami opens or updates a version PR on `tegami/sdk-version-packages`. It moves every SDK package to the next stable version and writes the publish lock.
3. The version PR's checks wait for approval, because the workflow's token opened it. Select **Approve workflows to run**, wait for the checks to pass, then merge.
4. Run **Release SDK** again. It publishes the new versions to `latest`, tags `sdk@<version>` and creates a GitHub release. Until every package in the publish lock is on npm and tagged, a run finishes that release and drafts nothing new.

## Connect trusted publishing

npm drops a trusted publisher that hasn't published within 48 hours of its creation. Connect the packages only when the release is ready to run, then run it the same day. If a connection expires, delete it in the package settings and create it again.

Do this for each of the eleven packages on npmjs.com:

1. Open the package's settings page, such as `https://www.npmjs.com/package/@inth/react/access`.
2. Under **Trusted Publisher**, select **GitHub Actions**.
3. Enter organization or user `inthhq`, repository `inth`, workflow filename `release-sdk.yml` and environment `npm-sdk`.
4. Allow it to publish with `npm publish`, not only to stage a publish. Save the connection and approve with two-factor authentication.

Or connect all eleven from a terminal, with npm 11.15 or later. At the first two-factor prompt, choose to skip it for five minutes, so the rest go through. The pause avoids npm's rate limit, and the loop stops at the first failure:

```sh
for name in sdk angular react svelte vue astro integrations nextjs nuxt tanstack-start node; do
  npm trust github "@inth/$name" --repo inthhq/inth --file release-sdk.yml --env npm-sdk --allow-publish --yes || break
  sleep 2
done
```

Either way, then open each package's settings page. Under **Publishing access**, select **Require two-factor authentication and disallow tokens**, then **Update Package Settings**. Trusted publishing still works, and no token can publish the package.

The workflow needs no npm token. npm exchanges GitHub's OIDC token for a short-lived publish credential, and CI releases carry provenance.
