import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { fullPlan, readWorkspaces } from "../plan.ts";
import { ROOT_CI_MANIFEST, SDK_TEST_GROUPS } from "./ci.config.ts";
import type { GeneratedTurboTask, ManagedRootTaskSpec } from "./ci.config.ts";
import { REPOSITORY_ROOT } from "./toolchain.ts";

export interface TurboTaskConfig {
  description?: string;
  dependsOn?: string[];
  inputs?: string[];
  env?: string[];
  passThroughEnv?: string[];
  outputs?: string[];
  tags?: string[];
  cache?: boolean;
  persistent?: boolean;
  with?: string[];
}

export interface PackageManifestFile {
  name?: string;
  scripts?: Record<string, string>;
}

export interface TurboConfigFile {
  $schema?: string;
  ui?: string;
  concurrency?: string;
  tasks?: Record<string, TurboTaskConfig>;
}

const UNSTABLE_ENV_VARS = new Set([
  "GITHUB_RUN_ID",
  "GITHUB_RUN_ATTEMPT",
  "GITHUB_SHA",
  "RUNNER_TEMP",
  "TMPDIR",
  "VERCEL_DEPLOYMENT_ID",
  "VERCEL_URL",
  "VERCEL_GIT_COMMIT_SHA",
]);

export const isManagedCiKey = (key: string): boolean => {
  const normalized = key.startsWith("//#") ? key.slice(3) : key;
  if (normalized === "ci:sync") {
    return false;
  }
  return normalized.startsWith("ci:");
};

export const scriptKeyForTask = (taskName: string): string =>
  taskName.startsWith("//#") ? taskName.slice(3) : taskName;

export interface AppliedRootManifest {
  nextPkg: PackageManifestFile;
  nextTurbo: TurboConfigFile;
  nextScripts: Record<string, string>;
  nextTasks: Record<string, TurboTaskConfig>;
}

export const applyRootManifest = (
  pkg: PackageManifestFile,
  turbo: TurboConfigFile,
  manifest: readonly ManagedRootTaskSpec[] = ROOT_CI_MANIFEST
): AppliedRootManifest => {
  const nextScripts: Record<string, string> = {};
  for (const [key, value] of Object.entries(pkg.scripts ?? {})) {
    if (!isManagedCiKey(key)) {
      nextScripts[key] = value;
    }
  }
  for (const task of manifest) {
    nextScripts[scriptKeyForTask(task.name)] = task.script;
  }

  const nextTasks: Record<string, TurboTaskConfig> = {};
  for (const [key, value] of Object.entries(turbo.tasks ?? {})) {
    if (!isManagedCiKey(key)) {
      nextTasks[key] = value;
    }
  }
  for (const task of manifest) {
    nextTasks[task.name] = task.turbo satisfies GeneratedTurboTask;
  }

  return {
    nextPkg: { ...pkg, scripts: nextScripts },
    nextScripts,
    nextTasks,
    nextTurbo: { ...turbo, tasks: nextTasks },
  };
};

const SKIP_NODE_MODULES_PREFIXES = [
  "docs",
  "patches",
  "tools/ci",
  "scripts",
] as const;

const dirCouldHaveNodeModules = (dir: string, repoRoot: string): boolean => {
  if (
    dir.includes("/src") ||
    SKIP_NODE_MODULES_PREFIXES.some((prefix) => dir.startsWith(prefix))
  ) {
    return false;
  }
  const fullDir = path.join(repoRoot, dir);
  return (
    !existsSync(fullDir) ||
    existsSync(path.join(fullDir, "package.json")) ||
    existsSync(path.join(fullDir, "node_modules")) ||
    dir === "packages/sdk/shared" ||
    dir === "packages/sdk"
  );
};

const auditInputGlobs = (
  taskName: string,
  inputs: readonly string[],
  repoRoot: string
): string[] => {
  const violations: string[] = [];
  const inputSet = new Set(inputs);
  const hasWildcardNodeModulesNegation = inputSet.has("!**/node_modules/**");

  for (const glob of inputs) {
    const crossPkgMatch = /^\$TURBO_ROOT\$\/(?<dir>[^!]+?)\/\*\*$/u.exec(glob);
    const rootDirMatch = taskName.startsWith("//#")
      ? /^(?<dir>[^!$*][^!]*?)\/\*\*$/u.exec(glob)
      : null;
    const dir = crossPkgMatch?.groups?.dir ?? rootDirMatch?.groups?.dir;
    if (!dir || dir.includes("**") || !dirCouldHaveNodeModules(dir, repoRoot)) {
      continue;
    }
    const isCrossPkg = Boolean(crossPkgMatch);
    if (!isCrossPkg && hasWildcardNodeModulesNegation) {
      continue;
    }
    const prefix = isCrossPkg ? "$TURBO_ROOT$/" : "";
    const exactNegation = `!${prefix}${dir}/node_modules/**`;
    const deepNegation = `!${prefix}${dir}/**/node_modules/**`;
    if (!inputSet.has(exactNegation) && !inputSet.has(deepNegation)) {
      violations.push(
        `turbo.json (${taskName}): glob "${glob}" must pair with "${exactNegation}" (or "!**/node_modules/**")`
      );
    }
  }
  return violations;
};

export const auditTurboTasks = (
  tasks: Record<string, TurboTaskConfig>,
  repoRoot: string = REPOSITORY_ROOT
): string[] => {
  const violations: string[] = [];

  for (const [taskName, taskDef] of Object.entries(tasks)) {
    const tags = taskDef.tags ?? [];
    const isCiTagged = tags.includes("ci");
    const { inputs } = taskDef;

    for (const variable of taskDef.env ?? []) {
      if (UNSTABLE_ENV_VARS.has(variable)) {
        violations.push(
          `turbo.json (${taskName}): unstable env var "${variable}" must live in passThroughEnv, never env`
        );
      }
    }

    if (taskName.startsWith("//#") && isCiTagged) {
      if (taskDef.cache === false) {
        violations.push(
          `turbo.json (${taskName}): root Vercel CI task must not set "cache": false`
        );
      }
      if (!inputs || inputs.length === 0) {
        violations.push(
          `turbo.json (${taskName}): root Vercel CI task must declare explicit narrow inputs`
        );
      }
    }

    if (inputs) {
      violations.push(...auditInputGlobs(taskName, inputs, repoRoot));
    }
  }

  return violations;
};

export const auditRootPackageScripts = (
  scripts: Record<string, string>,
  repoRoot: string = REPOSITORY_ROOT
): string[] => {
  const violations: string[] = [];
  for (const [name, command] of Object.entries(scripts)) {
    if (/pnpm\b[^&|;]*\brun\b[^&|;]*--\s+--shard=/u.test(command)) {
      violations.push(
        `package.json (scripts.${name}): pnpm run forwards literal "--"; pass "--shard=..." directly without "--"`
      );
    }
    const scriptRef =
      /\bnode\s+(?<script>tools\/ci\/vercel-ci\/[^\s'"]+\.ts)\b/u.exec(command);
    if (scriptRef?.groups?.script) {
      const fullTarget = path.join(repoRoot, scriptRef.groups.script);
      if (!existsSync(fullTarget)) {
        violations.push(
          `package.json (scripts.${name}): references missing CI runner file ${scriptRef.groups.script}`
        );
      }
    }
  }
  return violations;
};

/**
 * Ensures every testable `packages/sdk/*` workspace belongs to exactly one
 * `SDK_TEST_GROUPS` bucket so newly added SDK packages are never silently
 * skipped on Vercel CI.
 */
export const auditSdkPackageTestCoverage = (
  repoRoot: string = REPOSITORY_ROOT
): string[] => {
  const violations: string[] = [];
  const sdkRoot = path.join(repoRoot, "packages/sdk");
  const testableDirs = new Set<string>();
  for (const entry of readdirSync(sdkRoot)) {
    const manifestPath = path.join(sdkRoot, entry, "package.json");
    if (!existsSync(manifestPath)) {
      continue;
    }
    // SAFETY: package.json is a valid workspace manifest
    const manifest = JSON.parse(
      readFileSync(manifestPath, "utf-8")
    ) as PackageManifestFile;
    if (manifest.scripts?.test) {
      testableDirs.add(`packages/sdk/${entry}`);
    }
  }

  const assignedCounts = new Map<string, number>();
  for (const [group, dirs] of Object.entries(SDK_TEST_GROUPS)) {
    for (const dir of dirs) {
      assignedCounts.set(dir, (assignedCounts.get(dir) ?? 0) + 1);
      if (!testableDirs.has(dir)) {
        violations.push(
          `tools/ci/vercel-ci/ci.config.ts (SDK_TEST_GROUPS.${group}): "${dir}" does not exist or has no test script`
        );
      }
    }
  }

  for (const dir of testableDirs) {
    const count = assignedCounts.get(dir) ?? 0;
    if (count === 0) {
      violations.push(
        `${dir}: testable SDK package is missing from SDK_TEST_GROUPS in tools/ci/vercel-ci/ci.config.ts`
      );
    } else if (count > 1) {
      violations.push(
        `${dir}: listed ${count} times across SDK_TEST_GROUPS in tools/ci/vercel-ci/ci.config.ts`
      );
    }
  }

  return violations;
};

export const auditBrowserGroupCoverage = (
  manifest: readonly ManagedRootTaskSpec[] = ROOT_CI_MANIFEST,
  repoRoot: string = REPOSITORY_ROOT
): string[] => {
  const violations: string[] = [];
  const canonicalKinds = fullPlan(readWorkspaces(repoRoot), [
    "sdk",
  ]).browser.map((group) => group.kind);
  for (const kind of canonicalKinds) {
    const prefix = `//#ci:browser:${kind}`;
    const hasTask = manifest.some(
      (task) =>
        task.name === prefix ||
        task.name.startsWith(`${prefix}-`) ||
        task.name.startsWith(`${prefix}:`)
    );
    if (!hasTask) {
      violations.push(
        `tools/ci/vercel-ci/ci.config.ts: missing Vercel CI task(s) for browser group "${kind}"`
      );
    }
  }
  return violations;
};

const serializeJson = (value: PackageManifestFile | TurboConfigFile): string =>
  `${JSON.stringify(value, null, 2)}\n`;

export const syncOrCheck = (mode: "write" | "check"): string[] => {
  const issues: string[] = [];
  const pkgPath = path.join(REPOSITORY_ROOT, "package.json");
  const turboPath = path.join(REPOSITORY_ROOT, "turbo.json");
  const pkgRaw = readFileSync(pkgPath, "utf-8");
  const turboRaw = readFileSync(turboPath, "utf-8");
  // SAFETY: root package.json is a valid npm manifest object
  const pkgJson = JSON.parse(pkgRaw) as PackageManifestFile;
  // SAFETY: root turbo.json is a valid Turborepo configuration object
  const turboJson = JSON.parse(turboRaw) as TurboConfigFile;

  const { nextPkg, nextTurbo, nextScripts, nextTasks } = applyRootManifest(
    pkgJson,
    turboJson
  );

  if (mode === "write") {
    const nextPkgRaw = serializeJson(nextPkg);
    const nextTurboRaw = serializeJson(nextTurbo);
    if (nextPkgRaw !== pkgRaw) {
      writeFileSync(pkgPath, nextPkgRaw, "utf-8");
      console.log(`Updated ${path.relative(REPOSITORY_ROOT, pkgPath)}`);
    }
    if (nextTurboRaw !== turboRaw) {
      writeFileSync(turboPath, nextTurboRaw, "utf-8");
      console.log(`Updated ${path.relative(REPOSITORY_ROOT, turboPath)}`);
    }
  } else {
    if (JSON.stringify(pkgJson.scripts) !== JSON.stringify(nextScripts)) {
      issues.push(
        "package.json ci:* scripts are out of sync with tools/ci/vercel-ci/ci.config.ts (run `pnpm ci:sync`)"
      );
    }
    if (JSON.stringify(turboJson.tasks) !== JSON.stringify(nextTasks)) {
      issues.push(
        "turbo.json //#ci:* tasks are out of sync with tools/ci/vercel-ci/ci.config.ts (run `pnpm ci:sync`)"
      );
    }
    issues.push(
      ...auditTurboTasks(turboJson.tasks ?? {}),
      ...auditRootPackageScripts(pkgJson.scripts ?? {}),
      ...auditSdkPackageTestCoverage(),
      ...auditBrowserGroupCoverage()
    );
  }

  return issues;
};

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const checkMode = process.argv.includes("--check");
  const issues = syncOrCheck(checkMode ? "check" : "write");
  if (checkMode) {
    if (issues.length > 0) {
      console.error("CI configuration check failed:");
      for (const issue of issues) {
        console.error(`  - ${issue}`);
      }
      process.exit(1);
    }
    console.log(
      `CI configuration verified: ${ROOT_CI_MANIFEST.length} managed Vercel CI root tasks and all hash-hygiene/coverage invariants passed.`
    );
  }
}
