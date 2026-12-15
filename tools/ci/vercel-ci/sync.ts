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
  "npm",
  "packages",
  "packages/sdk",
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
    /\/scripts(?:\/|$)/u.test(dir) ||
    SKIP_NODE_MODULES_PREFIXES.some((prefix) => dir.startsWith(prefix))
  ) {
    return false;
  }
  if (WORKSPACE_PARENT_DIRS.has(dir) || dir === "packages/sdk/shared") {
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

// Process-scoped cache keyed by repoRoot; assumes workspace manifests do not
// mutate under the same path within a single CLI run or test process.
const sdkPlanCache = new Map<string, ReturnType<typeof fullPlan>>();

const readSdkPlan = (repoRoot: string): ReturnType<typeof fullPlan> => {
  const cached = sdkPlanCache.get(repoRoot);
  if (cached) {
    return cached;
  }
  const computed = fullPlan(readWorkspaces(repoRoot), ["sdk"]);
  sdkPlanCache.set(repoRoot, computed);
  return computed;
};

const auditSingleInputGlob = (
  taskName: string,
  glob: string,
  inputSet: ReadonlySet<string>,
  hasWildcardNodeModulesNegation: boolean,
  repoRoot: string
): string | undefined => {
  const crossPkgMatch = /^\$TURBO_ROOT\$\/(?<dir>[^!]+?)\/\*\*$/u.exec(glob);
  const rootDirMatch = taskName.startsWith("//#")
    ? /^(?<dir>[^!$*][^!]*?)\/\*\*$/u.exec(glob)
    : null;
  const dir = crossPkgMatch?.groups?.dir ?? rootDirMatch?.groups?.dir;
  if (!dir || dir.includes("**") || !dirCouldHaveNodeModules(dir, repoRoot)) {
    return undefined;
  }
  const isCrossPkg = Boolean(crossPkgMatch);
  if (!isCrossPkg && hasWildcardNodeModulesNegation) {
    return undefined;
  }
  const prefix = isCrossPkg ? "$TURBO_ROOT$/" : "";
  const exactNegation = `!${prefix}${dir}/node_modules/**`;
  const deepNegation = `!${prefix}${dir}/**/node_modules/**`;
  const requiresDeep =
    WORKSPACE_PARENT_DIRS.has(dir) ||
    hasNestedWorkspace(path.join(repoRoot, dir));
  const wildcardHint = isCrossPkg ? "" : ' (or "!**/node_modules/**")';
  if (requiresDeep) {
    return inputSet.has(deepNegation)
      ? undefined
      : `turbo.json (${taskName}): parent glob "${glob}" must pair with "${deepNegation}"${wildcardHint}`;
  }
  if (!inputSet.has(exactNegation) && !inputSet.has(deepNegation)) {
    return `turbo.json (${taskName}): glob "${glob}" must pair with "${exactNegation}"${wildcardHint}`;
  }
  return undefined;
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
    const violation = auditSingleInputGlob(
      taskName,
      glob,
      inputSet,
      hasWildcardNodeModulesNegation,
      repoRoot
    );
    if (violation) {
      violations.push(violation);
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

const parseSdkTestRunnerGroup = (
  script: string
): { group: string; invalidCorePreset?: boolean } | undefined => {
  const trimmed = script.trim();
  if (/^node\s+tools\/ci\/vercel-ci\/run\.ts\s+sdk-core-test$/u.test(trimmed)) {
    return { group: "core" };
  }
  const match =
    /^node\s+tools\/ci\/vercel-ci\/run\.ts\s+sdk-tests\s+(?<group>[a-z0-9-]+)$/u.exec(
      trimmed
    );
  if (!match?.groups?.group) {
    return undefined;
  }
  if (match.groups.group === "core") {
    return { group: "core", invalidCorePreset: true };
  }
  return { group: match.groups.group };
};

const collectCiExecutedSdkGroups = (
  manifest: readonly ManagedRootTaskSpec[],
  knownGroups: ReadonlySet<string>
) => {
  const counts = new Map<string, number>();
  const violations: string[] = [];
  for (const task of manifest) {
    if (!task.turbo.tags.includes("ci")) {
      continue;
    }
    const parsed = parseSdkTestRunnerGroup(task.script);
    if (!parsed) {
      continue;
    }
    if (parsed.invalidCorePreset) {
      violations.push(
        `tools/ci/vercel-ci/ci.config.ts (${task.name}): "sdk-tests core" is rejected by run.ts; use "sdk-core-test"`
      );
      continue;
    }
    if (!knownGroups.has(parsed.group)) {
      violations.push(
        `tools/ci/vercel-ci/ci.config.ts (${task.name}): unknown SDK_TEST_GROUPS entry "${parsed.group}"`
      );
      continue;
    }
    counts.set(parsed.group, (counts.get(parsed.group) ?? 0) + 1);
  }
  return { counts, violations };
};

/**
 * Ensures every canonical `fullPlan(...).sdkPackageTests` workspace belongs to
 * exactly one `SDK_TEST_GROUPS` bucket and that every group is executed by
 * exactly one CI-tagged task with a valid runner preset in `ROOT_CI_MANIFEST`.
 */
export const auditSdkPackageTestCoverage = (
  manifest: readonly ManagedRootTaskSpec[] = ROOT_CI_MANIFEST,
  repoRoot: string = REPOSITORY_ROOT
): string[] => {
  const plan = readSdkPlan(repoRoot);
  const testableDirs = new Set(plan.sdkPackageTests);
  const knownGroups = new Set(Object.keys(SDK_TEST_GROUPS));
  const { counts: ciExecutedGroups, violations } = collectCiExecutedSdkGroups(
    manifest,
    knownGroups
  );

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
    const executedCount = ciExecutedGroups.get(group) ?? 0;
    if (executedCount === 0) {
      violations.push(
        `tools/ci/vercel-ci/ci.config.ts: SDK_TEST_GROUPS.${group} has no CI-tagged "${expectedTask}" task executing its runner preset in ROOT_CI_MANIFEST`
      );
    } else if (executedCount > 1) {
      violations.push(
        `tools/ci/vercel-ci/ci.config.ts: SDK_TEST_GROUPS.${group} is executed ${executedCount} times across CI-tagged tasks`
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

const globPrefixToRegex = (prefix: string): RegExp => {
  const escaped = prefix.replaceAll(/[.+^${}()|[\]\\]/gu, String.raw`\$&`);
  const withWildcards = escaped
    .replaceAll("**/", "__DOUBLE_STAR_SLASH__")
    .replaceAll("**", "__DOUBLE_STAR__")
    .replaceAll("*", "[^/]*")
    .replaceAll("?", "[^/]")
    .replaceAll("__DOUBLE_STAR_SLASH__", "(?:.*/)?")
    .replaceAll("__DOUBLE_STAR__", ".*");
  return new RegExp(`^${withWildcards}(?:$|/)`, "u");
};

const matchesWholeDirGlob = (
  dir: string,
  pattern: string,
  allowBareDir: boolean
): boolean => {
  if (pattern === "**") {
    return true;
  }
  if (pattern.endsWith("/**")) {
    return globPrefixToRegex(pattern.slice(0, -3)).test(dir);
  }
  if (allowBareDir) {
    return globPrefixToRegex(pattern).test(dir);
  }
  return false;
};

const isDirCoveredByInputs = (
  dir: string,
  inputs: readonly string[]
): boolean => {
  let hasInclude = false;
  for (const glob of inputs) {
    if (glob.startsWith("!")) {
      if (matchesWholeDirGlob(dir, glob.slice(1), true)) {
        return false;
      }
      continue;
    }
    if (matchesWholeDirGlob(dir, glob, false)) {
      hasInclude = true;
    }
  }
  return hasInclude;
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
    (entry) =>
      entry.name === "//#ci:sdk-workspace-tests" &&
      entry.turbo.tags.includes("ci")
  );
  if (!task) {
    return [
      'tools/ci/vercel-ci/ci.config.ts: missing CI-tagged "//#ci:sdk-workspace-tests" task',
    ];
  }
  const plan = readSdkPlan(repoRoot);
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

interface ParsedBrowserEntry {
  taskName: string;
  selection: ReturnType<typeof parseBrowserSelection>;
}

const auditParityBrowserGroup = (
  entries: readonly ParsedBrowserEntry[]
): string[] => {
  const violations: string[] = [];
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
      (shard): shard is { index: number; total: number } => shard !== undefined
    );
  violations.push(
    ...auditShardSet('browser group "parity stories"', storyShards)
  );
  return violations;
};

const auditStandardBrowserGroup = (
  kind: string,
  targets: string,
  entries: readonly ParsedBrowserEntry[]
): string[] => {
  const sliced = entries.filter((entry) => entry.selection.slice !== undefined);
  const unsliced = entries.filter(
    (entry) => entry.selection.slice === undefined
  );
  if (sliced.length > 0 && unsliced.length > 0) {
    return [
      `tools/ci/vercel-ci/ci.config.ts: browser group "${kind}" mixes sliced and unsliced tasks`,
    ];
  }
  if (sliced.length === 0) {
    const violations: string[] = [];
    if (unsliced.length > 1) {
      violations.push(
        `tools/ci/vercel-ci/ci.config.ts: duplicate unsliced tasks for browser group "${kind}"`
      );
    }
    if (!targets) {
      violations.push(
        `tools/ci/vercel-ci/ci.config.ts: browser group "${kind}" has empty targets`
      );
    }
    return violations;
  }

  const shards = sliced
    .map((entry) => entry.selection.slice)
    .filter(
      (shard): shard is { index: number; total: number } => shard !== undefined
    );
  const violations = auditShardSet(`browser group "${kind}"`, shards);
  for (const entry of sliced) {
    if (
      entry.selection.slice &&
      !sliceTargets(targets, entry.selection.slice)
    ) {
      violations.push(
        `tools/ci/vercel-ci/ci.config.ts (${entry.taskName}): slice ${entry.selection.slice.index}/${entry.selection.slice.total} resolves zero targets for "${kind}"`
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
  const canonicalGroups = readSdkPlan(repoRoot).browser;
  const selectionsByKind = new Map<string, ParsedBrowserEntry[]>();

  for (const task of manifest) {
    if (!task.turbo.tags.includes("ci")) {
      continue;
    }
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

  const canonicalKinds = new Set<string>(
    canonicalGroups.map((group) => group.kind)
  );
  for (const [kind, entries] of selectionsByKind) {
    if (!canonicalKinds.has(kind)) {
      violations.push(
        `tools/ci/vercel-ci/ci.config.ts: unrecognized browser group "${kind}" in ${entries.map((entry) => entry.taskName).join(", ")}`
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
    violations.push(
      ...(group.kind === "parity"
        ? auditParityBrowserGroup(entries)
        : auditStandardBrowserGroup(group.kind, group.targets, entries))
    );
  }

  return violations;
};

const IMPORT_SPECIFIER =
  /^[ \t]*(?:import|export)\s+(?:type\s+)?(?:[^"'`\n;{}]*\{[^}]*\}\s+from\s+|[^"'`\n;]*?\s+from\s+)?["'](?<staticSpec>[^"']+)["']|(?:^|[^\w$.])import\(\s*["'](?<dynamicSpec>[^"']+)["']\s*\)/gmu;

const stripComments = (source: string): string =>
  source
    .replaceAll(/\/\*[\s\S]*?\*\//gu, "")
    .replaceAll(/(?<prefix>^|[^:])\/\/[^\n]*/gu, "$<prefix>");

const extractImportSpecifiers = (source: string): string[] => {
  const cleaned = stripComments(source);
  const specifiers: string[] = [];
  for (const match of cleaned.matchAll(IMPORT_SPECIFIER)) {
    const spec = match.groups?.staticSpec ?? match.groups?.dynamicSpec;
    if (spec) {
      specifiers.push(spec);
    }
  }
  return specifiers;
};

/**
 * Ensures runtime files under `tools/ci/vercel-ci/` stay zero-dependency for
 * native Node 24 execution: only `node:*` built-ins and relative `.ts` modules
 * inside `tools/ci/` with explicit `.ts` extensions.
 */
export const auditVercelCiImports = (
  vercelCiDir: string = path.join(REPOSITORY_ROOT, "tools/ci/vercel-ci"),
  allowedRoot: string = path.join(REPOSITORY_ROOT, "tools/ci")
): string[] => {
  const violations: string[] = [];
  const normalizedRoot = path.resolve(allowedRoot);
  for (const entry of readdirSync(vercelCiDir, { withFileTypes: true })) {
    if (
      !entry.isFile() ||
      !entry.name.endsWith(".ts") ||
      entry.name.endsWith(".test.ts")
    ) {
      continue;
    }
    const filePath = path.join(vercelCiDir, entry.name);
    const label = `tools/ci/vercel-ci/${entry.name}`;
    const source = readFileSync(filePath, "utf-8");
    for (const specifier of extractImportSpecifiers(source)) {
      if (specifier.startsWith("node:")) {
        continue;
      }
      if (!specifier.startsWith(".")) {
        violations.push(
          `${label}: external import "${specifier}" is disallowed; tools/ci/vercel-ci/ must import only node:* built-ins and relative .ts modules under tools/ci/`
        );
        continue;
      }
      if (!specifier.endsWith(".ts")) {
        violations.push(
          `${label}: relative import "${specifier}" must include an explicit .ts extension for native Node 24 execution`
        );
        continue;
      }
      const target = path.resolve(vercelCiDir, specifier);
      const rel = path.relative(normalizedRoot, target);
      if (rel.startsWith("..") || path.isAbsolute(rel)) {
        violations.push(
          `${label}: relative import "${specifier}" escapes tools/ci/; keep Vercel CI runtime imports inside tools/ci/`
        );
      } else if (!existsSync(target)) {
        violations.push(
          `${label}: relative import "${specifier}" points to missing file`
        );
      }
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
      ...auditBrowserGroupCoverage(),
      ...auditVercelCiImports()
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
