import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { fullPlan, readWorkspaces } from "../plan.ts";
import { ROOT_CI_MANIFEST, SDK_TEST_GROUPS } from "./ci.config.ts";
import type { GeneratedTurboTask, ManagedRootTaskSpec } from "./ci.config.ts";
import { parseBrowserSelection, parseSlice, sliceTargets } from "./run.ts";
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

const isUnstableEnvVar = (variable: string): boolean =>
  UNSTABLE_ENV_VARS.has(variable) || variable.startsWith("VERCEL_");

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

const WORKSPACE_PARENT_DIRS = new Set([
  "apps",
  "benchmarks",
  "examples",
  "internals",
  "internals/doc-snippets",
  "internals/fixtures",
  "internals/next-compat",
  "packages",
  "packages/sdk",
  "packages/sdk/shared",
]);

const hasNestedWorkspace = (fullDir: string): boolean => {
  try {
    for (const entry of readdirSync(fullDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === "node_modules") {
        continue;
      }
      const child = path.join(fullDir, entry.name);
      if (
        existsSync(path.join(child, "package.json")) ||
        existsSync(path.join(child, "node_modules"))
      ) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
};

const dirCouldHaveNodeModules = (dir: string, repoRoot: string): boolean => {
  if (
    dir.includes("/src") ||
    dir.includes("/scripts") ||
    SKIP_NODE_MODULES_PREFIXES.some((prefix) => dir.startsWith(prefix))
  ) {
    return false;
  }
  if (WORKSPACE_PARENT_DIRS.has(dir)) {
    return true;
  }
  const fullDir = path.join(repoRoot, dir);
  return (
    !existsSync(fullDir) ||
    existsSync(path.join(fullDir, "package.json")) ||
    existsSync(path.join(fullDir, "node_modules")) ||
    hasNestedWorkspace(fullDir)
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
      if (isUnstableEnvVar(variable)) {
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
      } else if (
        taskName.startsWith("//#ci:") &&
        inputs.includes("$TURBO_DEFAULT$")
      ) {
        violations.push(
          `turbo.json (${taskName}): root Vercel CI task must not include "$TURBO_DEFAULT$" (hashes the entire repo)`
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
 * Ensures every canonical `fullPlan(...).sdkPackageTests` workspace belongs to
 * exactly one `SDK_TEST_GROUPS` bucket and that every group has a runnable task
 * in `ROOT_CI_MANIFEST`.
 */
export const auditSdkPackageTestCoverage = (
  manifest: readonly ManagedRootTaskSpec[] = ROOT_CI_MANIFEST,
  repoRoot: string = REPOSITORY_ROOT
): string[] => {
  const violations: string[] = [];
  const plan = fullPlan(readWorkspaces(repoRoot), ["sdk"]);
  const testableDirs = new Set(plan.sdkPackageTests);

  const assignedCounts = new Map<string, number>();
  for (const [group, dirs] of Object.entries(SDK_TEST_GROUPS)) {
    for (const dir of dirs) {
      assignedCounts.set(dir, (assignedCounts.get(dir) ?? 0) + 1);
      if (!testableDirs.has(dir)) {
        violations.push(
          `tools/ci/vercel-ci/ci.config.ts (SDK_TEST_GROUPS.${group}): "${dir}" is not in fullPlan.sdkPackageTests`
        );
      }
    }

    if (group === "core" && dirs.length !== 1) {
      violations.push(
        `tools/ci/vercel-ci/ci.config.ts (SDK_TEST_GROUPS.core): expected exactly 1 workspace, found ${dirs.length}`
      );
    }

    const expectedTask = `//#ci:sdk-tests:${group}`;
    const hasTask = manifest.some(
      (task) =>
        task.name === expectedTask || task.name.startsWith(`${expectedTask}-`)
    );
    if (!hasTask) {
      violations.push(
        `tools/ci/vercel-ci/ci.config.ts: SDK_TEST_GROUPS.${group} has no corresponding "${expectedTask}" task in ROOT_CI_MANIFEST`
      );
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

const matchesDirGlob = (dir: string, pattern: string): boolean => {
  if (pattern === `${dir}/**`) {
    return true;
  }
  if (pattern.endsWith("/**")) {
    const prefix = pattern.slice(0, -3);
    if (dir === prefix || dir.startsWith(`${prefix}/`)) {
      return true;
    }
  }
  return false;
};

const isDirCoveredByInputs = (
  dir: string,
  inputs: readonly string[]
): boolean => {
  let covered = false;
  for (const glob of inputs) {
    if (glob.startsWith("!")) {
      if (matchesDirGlob(dir, glob.slice(1))) {
        covered = false;
      }
      continue;
    }
    if (matchesDirGlob(dir, glob)) {
      covered = true;
    }
  }
  return covered;
};

/**
 * Ensures every workspace in `fullPlan(...).sdkWorkspaceTests` is covered by
 * `//#ci:sdk-workspace-tests` inputs so edits to a workspace can never hit a
 * stale cache.
 */
export const auditSdkWorkspaceTestInputs = (
  manifest: readonly ManagedRootTaskSpec[] = ROOT_CI_MANIFEST,
  repoRoot: string = REPOSITORY_ROOT
): string[] => {
  const violations: string[] = [];
  const task = manifest.find(
    (entry) => entry.name === "//#ci:sdk-workspace-tests"
  );
  if (!task) {
    return [
      'tools/ci/vercel-ci/ci.config.ts: missing "//#ci:sdk-workspace-tests" task',
    ];
  }
  const plan = fullPlan(readWorkspaces(repoRoot), ["sdk"]);
  for (const dir of plan.sdkWorkspaceTests) {
    if (!isDirCoveredByInputs(dir, task.turbo.inputs)) {
      violations.push(
        `tools/ci/vercel-ci/ci.config.ts (//#ci:sdk-workspace-tests): missing input glob covering sdkWorkspaceTests dir "${dir}"`
      );
    }
  }
  return violations;
};

const auditShardSet = (
  label: string,
  shards: readonly { index: number; total: number }[]
): string[] => {
  const violations: string[] = [];
  if (shards.length === 0) {
    violations.push(
      `tools/ci/vercel-ci/ci.config.ts: missing shards for ${label}`
    );
    return violations;
  }
  const totals = new Set(shards.map((shard) => shard.total));
  if (totals.size !== 1) {
    violations.push(
      `tools/ci/vercel-ci/ci.config.ts: inconsistent shard totals for ${label}: ${[...totals].join(", ")}`
    );
    return violations;
  }
  const expectedTotal = shards[0]?.total ?? 0;
  const seen = new Map<number, number>();
  for (const shard of shards) {
    seen.set(shard.index, (seen.get(shard.index) ?? 0) + 1);
  }
  for (const [index, count] of seen) {
    if (count > 1) {
      violations.push(
        `tools/ci/vercel-ci/ci.config.ts: duplicate shard ${index}/${expectedTotal} for ${label}`
      );
    }
  }
  for (let i = 1; i <= expectedTotal; i += 1) {
    if (!seen.has(i)) {
      violations.push(
        `tools/ci/vercel-ci/ci.config.ts: missing shard ${i}/${expectedTotal} for ${label}`
      );
    }
  }
  return violations;
};

const parseBrowserTaskArgs = (script: string): string[] | undefined => {
  const match =
    /\bnode\s+tools\/ci\/vercel-ci\/run\.ts\s+browser\s+(?<rest>.+)$/u.exec(
      script.trim()
    );
  if (!match?.groups?.rest) {
    return undefined;
  }
  return match.groups.rest.trim().split(/\s+/u);
};

export const auditBrowserGroupCoverage = (
  manifest: readonly ManagedRootTaskSpec[] = ROOT_CI_MANIFEST,
  repoRoot: string = REPOSITORY_ROOT
): string[] => {
  const violations: string[] = [];
  const canonicalGroups = fullPlan(readWorkspaces(repoRoot), ["sdk"]).browser;
  const selectionsByKind = new Map<
    string,
    {
      taskName: string;
      selection: ReturnType<typeof parseBrowserSelection>;
    }[]
  >();

  for (const task of manifest) {
    const args = parseBrowserTaskArgs(task.script);
    if (!args) {
      continue;
    }
    try {
      const selection = parseBrowserSelection(args);
      const list = selectionsByKind.get(selection.kind) ?? [];
      list.push({ selection, taskName: task.name });
      selectionsByKind.set(selection.kind, list);
    } catch (error) {
      violations.push(
        `tools/ci/vercel-ci/ci.config.ts (${task.name}): invalid browser runner args (${String(error)})`
      );
    }
  }

  for (const group of canonicalGroups) {
    const entries = selectionsByKind.get(group.kind) ?? [];
    if (entries.length === 0) {
      violations.push(
        `tools/ci/vercel-ci/ci.config.ts: missing Vercel CI task(s) for browser group "${group.kind}"`
      );
      continue;
    }

    if (group.kind === "parity") {
      const restCount = entries.filter(
        (entry) => entry.selection.parityPart === "rest"
      ).length;
      if (restCount !== 1) {
        violations.push(
          `tools/ci/vercel-ci/ci.config.ts: browser group "parity" must have exactly 1 "rest" task, found ${restCount}`
        );
      }
      const storyShards = entries
        .filter((entry) => entry.selection.parityPart === "stories")
        .map((entry) => parseSlice(entry.selection.parityStoryShard))
        .filter(
          (shard): shard is { index: number; total: number } =>
            shard !== undefined
        );
      violations.push(
        ...auditShardSet('browser group "parity stories"', storyShards)
      );
      continue;
    }

    const sliced = entries.filter(
      (entry) => entry.selection.slice !== undefined
    );
    const unsliced = entries.filter(
      (entry) => entry.selection.slice === undefined
    );
    if (sliced.length > 0 && unsliced.length > 0) {
      violations.push(
        `tools/ci/vercel-ci/ci.config.ts: browser group "${group.kind}" mixes sliced and unsliced tasks`
      );
      continue;
    }

    if (sliced.length > 0) {
      const shards = sliced
        .map((entry) => entry.selection.slice)
        .filter(
          (shard): shard is { index: number; total: number } =>
            shard !== undefined
        );
      violations.push(
        ...auditShardSet(`browser group "${group.kind}"`, shards)
      );
      for (const entry of sliced) {
        if (
          entry.selection.slice &&
          !sliceTargets(group.targets, entry.selection.slice)
        ) {
          violations.push(
            `tools/ci/vercel-ci/ci.config.ts (${entry.taskName}): slice ${entry.selection.slice.index}/${entry.selection.slice.total} resolves zero targets for "${group.kind}"`
          );
        }
      }
    } else if (!group.targets) {
      violations.push(
        `tools/ci/vercel-ci/ci.config.ts: browser group "${group.kind}" has empty targets`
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
      ...auditSdkWorkspaceTestInputs(),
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
