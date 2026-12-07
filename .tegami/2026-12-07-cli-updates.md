---
packages:
  "group:inth": patch
---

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
