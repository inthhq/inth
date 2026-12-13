## @inth/cli@0.0.14

### Set a project's Inth policy and legal links from the CLI

New `inth consent` commands edit Inth policies, which every new project uses: `policies-list`, `policy-document-get`, `preset-apply`, `policy-upsert`, `policy-remove`, `policies-batch`, `policy-document-update` and `policies-publish`. For example, `inth consent preset-apply --project <id> --preset europe_iab --yes` sets an IAB TCF policy. Writes publish at once unless you pass `--publish false`, and a change that loosens protections needs `--dry-run` first and then `--confirm-digest`.

`inth consent config-update` now sets the banner's legal links with `--privacy-policy-url`, `--cookie-policy-url`, `--terms-url` and `--notice-at-collection-url`. Setting a link requires a hosted API that accepts `legalLinks` for your project. An empty value clears a link. `inth consent config-get` shows them.

`consent policies-set` and `consent translations-set` are for legacy c15t projects. When the API refuses them because a project uses Inth policies, the CLI now prints the reason and the commands to use instead.

### Get setup prompts for Angular and Solid

Run `inth init prompt` in an Angular or Solid app to get instructions for your coding agent. The prompt uses standalone providers for Angular and checks the Solid version before choosing a package. Solid 1 apps keep the JavaScript integration.

### Explain credential store failures during sign-in

Cancelling a macOS Keychain prompt now exits with code 130. When a Linux keyring cannot save a session, the CLI suggests how to check access and run supported commands headlessly.

## @inth/cli@0.0.13

### Fall back to anonymous setup in `inth init` when the credential store is unavailable

On headless Linux systems without a reachable D-Bus session bus, `libsecret`, or a running Secret Service, `inth init` now falls back to anonymous sandbox setup instead of failing with `credential_store_unavailable`.

### Support mobile apps in `inth init` and remove `inth mobile setup`

`inth init` now detects Expo, bare React Native, NitroUI, Swift, and Android apps (or accepts `--framework expo|react-native|nitro-ui|swift|android`) and generates a mobile agent setup prompt using the same project selection and 72-hour sandbox flow as web apps. Removed the standalone `inth mobile setup` scaffolding command.

## @inth/cli@0.0.12

### Filter MCP tools with `--toolsets` and `--omit-tools`

`inth mcp setup` and `inth mcp` take `--toolsets <list>` and `--omit-tools <list>` to limit the tools the hosted Inth MCP server exposes. `inth mcp list` and `inth mcp remove` recognize filtered entries.

## @inth/cli@0.0.11

### Remove outdated `inth init scaffold` references from CLI docs

Updated `packages/cli/AGENT-USAGE.md`, `packages/cli/README.md`, and the CLI commands reference to describe the current agent, copy, and prompt paths and note that `inth init` has no `scaffold` action.

## @inth/cli@0.0.10

### Fix sandbox provisioning in `inth init`

Signed out, `inth init` failed with "undefined is not representable in the target union" before it created a sandbox project. It failed while adding `.env.local` and `.inth/claim.json` to `.gitignore`. `inth init` now creates the 72-hour sandbox, writes its credentials to `.env.local`, and adds both files to `.gitignore`.

## @inth/cli@0.0.9

### Setup commands (`inth init`, `inth mobile setup`, `inth c15t`)

- Added `inth init` for coding-agent setup of `@inth/*` web packages (including claimable 72-hour sandboxes when signed out).
- Added `inth mobile setup` for Expo, bare React Native, Swift, and Android apps.
- Updated `inth c15t` scaffolds to generate Inth names (`InthProvider`, `PrivacyChoicesLink`, `*_INTH_PROJECT_URL`), resolve `@inth/*` from `@latest` instead of `@3`, accept `revnu`, share scripts in SvelteKit and TanStack Start, and limit Solid controls to declared categories.

### Environment-aware CLI auth

- `inth login` and auth errors now adapt to CI (`INTH_TOKEN` required), coding agent shells (browser sign-in without a TTY, 90-second wait cap), non-interactive shells, and SSH/cloud sandboxes.

### Commands and packaging

- Added `--minimum-c15t-major` to `inth consent config-update` and experimental `inth document hash`.
- Passed `approvedAuditPolicy` through to the API unchanged in `inth website create` and `update`.
- Excluded vendored mobile test files from native `@inth/cli-*` packages.

## @inth/cli@0.0.8

### Review vendors seen on a project

`inth vendor list --project <project-id>` lists the vendors scans saw on a project, with their category, state, and vendor ID. `--state active` shows only vendors nobody has decided on yet. `inth vendor get <vendor-id> --project <project-id>` shows a vendor's hosts, when it was last seen, what loaded it, and its open Inbox finding. Both work with API keys.

`inth vendor approve <vendor-id> --project <project-id>` accepts a vendor seen on a project and resolves its runtime Inbox finding. `inth vendor ignore` ignores the vendor and dismisses the finding. Both print the vendor's name, its new state, and the finding they closed.

`inth inbox get` now shows the vendor behind a runtime finding: its name, vendor ID, project ID, state, and what loaded it, such as a script URL or a Google Tag Manager container.

Browser sign-ins now request `vendors.write`. Run `inth login` again to approve vendors from an existing sign-in. Organization API keys cannot make vendor decisions.

### Upgrade c15t apps to v3 with `inth c15t codemods`

`inth c15t codemods` runs the c15t v2 to v3 codemods. Name the codemods to run, and add `--dry-run` to preview the changes first. `--list` prints them in the order they run. It needs no sign-in or Inth project.

Its output matches `c15t codemods` from `@c15t/cli@3.1.0`, with one exception: offline mode stays as it is, with a `TODO(c15t v3)` comment to finish by hand.

## @inth/cli@0.0.7

### Include the installation ID and install method in usage events

Usage events now include the random installation ID as `installation_id`, including events from signed-in users, so installations can be counted separately from people. Signed-in events still use the Inth user ID as their identity, and the installation ID is now linked to it.

Events also include `install_method`, the same check `inth update` uses to choose how to update: `standalone` for the install script's executable, a package manager for global installations, `temporary` for `npx`, `pnpm dlx`, or `bunx`, or `project` for a project dependency.

### Point the c15t setup guide at v3

The bundled `docs/c15t-setup.md` now sets up c15t v3: the `c15t` package with framework subpaths, `@c15t/integrations` for vendor helpers, exact versions resolved from the `alpha` dist-tag, and links to v3.c15t.com. Apps on c15t v2 are pointed at the upgrade guide. The guide previously linked v2 quickstarts, so agents following it installed c15t v2.

### Set up c15t without an experimental flag

`inth c15t` is available by default and appears in CLI help, including JSON command discovery. The generator now uses `@c15t/cli@3.0.0`, writes the v3 framework quickstart files, and installs `c15t@3`. Existing `.env` files stay intact, with instructions for adding or replacing the backend URL assignment. Agent setup prompts use the latest v3 integration guidance.

The setup picker recommends a coding agent first, or a prompt to paste into your agent when none is installed. Help and docs recommend this path to adapt the integration to an existing app and verify consent in a browser. Scaffolding remains available as an explicit choice. Agent prompts keep existing c15t installations on their current major unless the user requests an upgrade.

For existing HTML pages, scaffold only recommends missing inserts. A page that already loads c15t's script receives instructions for adding the preferences link without loading c15t twice.

HTML scaffolding works without `package.json`. JSON scaffold plans expose file paths and existence flags while keeping existing file contents private.

Next.js scaffolding keeps routes in the active `app`, `pages`, `src/app`, or `src/pages` directory. Existing Next.js config files stay intact, with instructions for wrapping their current options in `withConsentManifest`.

Next.js quickstart entry points do not assume an app stylesheet or path alias. Astro autodetection defaults to static output; use `--framework astro` for the server template.

Next.js scaffolding preserves existing JavaScript and TypeScript entry filenames and gives integration instructions without creating competing routes. SvelteKit scaffolds include the adapter imported by the generated Vite config, preserving its declared version or selecting one for the app's SvelteKit major.

React scaffolding uses the default export from Vite's conventional `src/App` component. HTML sites without `package.json` can scaffold on filesystems that do not support hard links, using an exclusive copy and a recovery record while preserving competing files.

SvelteKit scaffolding checks for stable Kit 2.63+ or 3.x before writing files or creating a project. Older apps receive upgrade guidance without changes to their config or package versions.

Next.js Pages Router scaffolding follows literal `pageExtensions` lists, including custom JavaScript and TypeScript suffixes. Nuxt 3 scaffolding uses its root app component and preserves existing config filenames. Computed source paths and unverified SvelteKit ranges receive guidance before file creation.

When a backend variable already exists in `.env`, scaffold tells you to replace its assignment instead of adding a duplicate. The file and unrelated values stay private and unchanged.

## @inth/cli@0.0.6

### Explain why the credential store is unavailable

When the system credential store can't be reached, `--json` output now returns `credential_store_unavailable` instead of `command_failed`, including from `inth logout`. These failures are no longer sent to error reporting.

On Linux, the message now names the cause: libsecret is missing, the session bus can't be reached, or no Secret Service is running. Inside Codex's sandbox, which blocks the session bus, the CLI returns `sandbox_restricted` and says to run the command outside the sandbox, as it already does for Cursor.

### Try c15t v3 setup with `inth c15t` (experimental)

Set `INTH_EXPERIMENTAL_C15T=1` to enable `inth c15t`, which sets up c15t v3 in the current app. Choose an Inth project or create one, then pick how to set up c15t: start a coding agent (Codex, Claude Code, Cursor, Grok, or fx) with the c15t setup prompt, add the c15t files to the app and install its packages, or print the prompt for another agent. `--codex`, `--claude`, `--cursor`, `--grok`, and `--fx` start that agent directly. `inth c15t scaffold` and `inth c15t prompt` support `--json` for scripts.

The command uses c15t v3 prereleases and stays hidden from help until v3 ships. Without the variable, `inth c15t` remains an unknown command.

## @inth/cli@0.0.5

### Update the CLI with `inth update`

Install on macOS or Linux without Node.js: `curl -fsSL https://inth.com/cli/install.sh | sh`.

`inth update` installs the latest release the way the CLI was installed: with the install script, or with a global npm, pnpm, bun, or Yarn installation. `inth update --check` reports whether a release is available. Interactive commands check npm at most once a day and print a notice when a newer release exists. Set `INTH_UPDATE_CHECK_DISABLED=1` or `NO_UPDATE_NOTIFIER=1` to turn the check off.

## @inth/cli@0.0.4

### Send feedback from the CLI

Add `inth feedback` to report Inth failures, documentation mismatches, and feature requests. Supports structured flags, JSON bodies and output, and existing sign-ins and API keys. Only category and message are required. The API deduplicates identical reports from the same caller within a UTC day. Rate-limit errors return immediately without waiting or retrying.

## @inth/cli@0.0.3

### Explain failures inside Cursor's agent sandbox

When Cursor's sandbox blocks the CLI state directory, the system credential store, or the Inth API, the CLI now returns the `sandbox_restricted` error code. The message names the likely block and asks you to run the command outside the sandbox. The install docs also explain how to install from a sandboxed agent terminal, including npm's misleading report of a root-owned cache.

## @inth/cli@0.0.2

### Sign the macOS binary with a Developer ID

The Apple silicon binary is now signed with a Developer ID certificate and the hardened runtime. When you choose **Always Allow** at the Keychain prompt, the approval now carries over to later CLI updates instead of prompting again after each upgrade.

## @inth/cli@0.0.1

### Store credentials and preferences under `com.inth.cli`

Sign-ins are now saved under the `com.inth.cli` credential service instead of `com.inth.cli.scriptc`. Preferences move to `~/Library/Application Support/com.inth.cli` on macOS and `%APPDATA%\com.inth.cli` on Windows. Linux keeps `$XDG_STATE_HOME/inth`.

Existing sign-ins and organization preferences are not migrated. Run `inth login` once after upgrading. On macOS, you can delete the old `com.inth.cli.scriptc` item in Keychain Access and the `inth-scriptc` folder.

## @inth/cli@0.0.0

### Publish the Inth CLI

Install `@inth/cli` to run the Inth CLI on Apple silicon Macs, Linux arm64/x64, or Windows x64. The package selects the native executable for your platform.
