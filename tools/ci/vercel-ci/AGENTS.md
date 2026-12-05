# Vercel CI tooling instructions (`tools/ci/vercel-ci/`)

Zero-dependency native Node 24 TypeScript CI orchestration layer for Vercel CI.
Read [`.agents/skills/inth-ci-performance/SKILL.md`](../../../.agents/skills/inth-ci-performance/SKILL.md)
before changing task definitions, sharding, or container setup.

## Files

- `ci.config.ts`: single source of truth for all managed Vercel CI root tasks
  (`//#ci:*`), shard counts, CPU tiers, `dependsOn`, `inputs`, and
  `SDK_TEST_GROUPS`.
- `sync.ts`: generator (`pnpm ci:sync`) and invariant checker (`pnpm ci:check`,
  enforced as `//#ci:check` on Vercel CI).
- `run.ts`: unified preset runner invoked as `node tools/ci/vercel-ci/run.ts <preset>`.
- `toolchain.ts`: SHA-256 verified downloads, merged `dnf` (`install_weak_deps=False`,
  `tsflags=nodocs`) and `apt-get`, `Promise.allSettled`-safe `runParallel()`,
  structured `[ci] phase=<name> duration=<X.X>s` logs, and `tini` subreaper.
- `bootstrap.sh`: `vercel.json` install command (overlaps Bun download with
  `pnpm install --frozen-lockfile --trust-lockfile`).
- `ci.test.ts`: unit tests executed automatically by `pnpm test:unit` (`//#test:unit`).

## Rules

- **Never hand-edit managed `ci:*` entries** in root `package.json` or
  `turbo.json`. Edit `ci.config.ts` and run `pnpm ci:sync`.
- **Keep `tools/ci/vercel-ci/` zero external npm dependencies.** Import only
  Node built-ins and relative `.ts` modules under `tools/ci/` (such as sibling
  files and `../plan.ts`) with explicit `.ts` extensions so Node 24 executes
  them directly without a build step.
- **Keep `dnf` lean and explicit.** Because `installOsPackages()` passes
  `--setopt=install_weak_deps=False --setopt=tsflags=nodocs`, list every
  required binary/library explicitly.
- **Spread `ctx.env()` AFTER base env maps** after `runParallel()` finishes so
  `PATH` additions from `installZig` / `installCmake` are never overwritten.
- **Never pass `--` before `--shard=i/n` in `pnpm run`.** Pass `--shard=i/n`
  directly without an extra `--`.
- **Verify locally before pushing:**

```bash
pnpm ci:sync && pnpm ci:check && pnpm test:unit tools/ci/vercel-ci/ci.test.ts
```
