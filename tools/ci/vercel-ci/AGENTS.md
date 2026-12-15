# Vercel CI tooling instructions (`tools/ci/vercel-ci/`)

Zero-dependency native Node 24 TypeScript CI orchestration layer for Vercel CI.
Read [`.agents/skills/inth-ci-performance/SKILL.md`](../../../.agents/skills/inth-ci-performance/SKILL.md)
before changing task definitions, sharding, or container setup.

## Files

- `ci.config.ts`: single source of truth for managed Vercel CI root tasks (`//#ci:*`) and `SDK_TEST_GROUPS`.
- `sync.ts`: generator (`pnpm ci:sync`) and invariant checker (`pnpm ci:check`, `//#ci:check`).
- `run.ts`: preset runner (`node tools/ci/vercel-ci/run.ts <preset>`).
- `toolchain.ts`: SHA-256 verified tool downloads, `dnf`/`apt-get`, `runParallel()`, `tini` subreaper, and `ToolContext.env(overrides)`.
- `bootstrap.sh`: `vercel.json` install command.
- `ci.test.ts`: unit tests run by `pnpm test:unit`.

## Rules

| Rule | Enforced by |
| --- | --- |
| Edit `ci.config.ts` and run `pnpm ci:sync`; never hand-edit generated `ci:*` entries | `pnpm ci:check` |
| Keep `tools/ci/vercel-ci/` zero external npm deps with explicit `.ts` imports under `tools/ci/` | `pnpm ci:check` (`auditVercelCiImports`) |
| Keep `installZig`/`installCmake` `PATH` entries ahead of overrides | Architecture: `ctx.env(overrides)` |
| Never pass `--` before `--shard=i/n` in `pnpm run` | `pnpm ci:check` (`auditRootPackageScripts`) |
| List every required binary/library in `installOsPackages({ dnf })` (`install_weak_deps=False`) | nothing (judgment) |

```bash
pnpm ci:sync && pnpm ci:check && pnpm test:unit tools/ci/vercel-ci/ci.test.ts
```
