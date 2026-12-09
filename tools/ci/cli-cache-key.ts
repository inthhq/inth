// Computes a content hash of every input that affects the native CLI build,
// test suite, and npm package so pull request CI can reuse verified artifacts
// when only non-CLI files changed. Uses Node built-ins only so it can run
// before `pnpm install`.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CLI_IGNORED_DIRS = new Set([
  ".turbo",
  "artifacts",
  "build",
  "dist",
  "dist-bin",
  "node_modules",
]);

const CLI_IGNORED_PREFIXES = ["packages/cli/vendor/c15t-mobile/"];

const NPM_IGNORED_DIRS = new Set(["bin", "node_modules"]);

const toPosix = (filePath: string): string => filePath.replaceAll("\\", "/");

const walkFiles = (
  root: string,
  relativeDir: string,
  ignoredDirs: Set<string>,
  ignoredPrefixes: string[]
): string[] => {
  const dir = path.join(root, relativeDir);
  if (!existsSync(dir)) {
    return [];
  }
  const files: string[] = [];
  const entries = readdirSync(dir, { withFileTypes: true }).toSorted((a, b) =>
    a.name.localeCompare(b.name)
  );
  for (const entry of entries) {
    const relative = toPosix(path.join(relativeDir, entry.name));
    if (entry.isDirectory()) {
      if (
        ignoredDirs.has(entry.name) ||
        ignoredPrefixes.some((prefix) => `${relative}/`.startsWith(prefix))
      ) {
        continue;
      }
      files.push(...walkFiles(root, relative, ignoredDirs, ignoredPrefixes));
    } else if (entry.isFile()) {
      if (ignoredPrefixes.some((prefix) => relative.startsWith(prefix))) {
        continue;
      }
      files.push(relative);
    }
  }
  return files;
};

const unquote = (value: string) =>
  value.startsWith("'") && value.endsWith("'")
    ? value.slice(1, -1).replaceAll("''", "'")
    : value;

/** Every two-space-indented entry of each top-level lockfile section. */
const lockfileEntries = (lockfileText: string) => {
  const sections = new Map<string, Map<string, string[]>>();
  let section: Map<string, string[]> | undefined;
  let entry: string[] | undefined;
  for (const line of lockfileText.split(/\r?\n/u)) {
    if (/^\S/u.test(line)) {
      section = new Map();
      sections.set(line.replace(/:.*$/u, ""), section);
      entry = undefined;
      continue;
    }
    const key = /^ {2}(?<key>\S.*?):(?: |$)/u.exec(line)?.groups?.key;
    if (section && key !== undefined) {
      entry = [line];
      section.set(unquote(key), entry);
    } else if (entry && line.trim() !== "") {
      entry.push(line);
    }
  }
  return sections;
};

const dependencyFields = new Set([
  "dependencies",
  "devDependencies",
  "optionalDependencies",
]);

const peerFields = new Set(["peerDependencies"]);

/** `[name, version]` for each dependency an importer or snapshot entry lists. */
const entryDependencies = (lines: string[], fields = dependencyFields) => {
  const found: [string, string][] = [];
  let field = "";
  let name = "";
  for (const line of lines) {
    const fieldName = /^ {4}(?<field>\S+):/u.exec(line)?.groups?.field;
    if (fieldName !== undefined) {
      field = fieldName;
      continue;
    }
    if (!fields.has(field)) {
      continue;
    }
    // Snapshots list `name: version`; importers list `name:` and then
    // `specifier` and `version` beneath it.
    const dependency = /^ {6}(?<name>\S.*?):(?: (?<version>.+))?$/u.exec(
      line
    )?.groups;
    if (dependency?.name !== undefined) {
      name = unquote(dependency.name);
      if (dependency.version !== undefined) {
        found.push([name, unquote(dependency.version)]);
      }
      continue;
    }
    const version = /^ {8}version: (?<version>.+)$/u.exec(line)?.groups
      ?.version;
    if (version !== undefined) {
      found.push([name, unquote(version)]);
    }
  }
  return found;
};

/** `name@1.0.0` from a lockfile key such as `name@1.0.0(peer@2.0.0)`. */
const packageId = (key: string) => key.split("(")[0] ?? key;

/** The package a dependency resolves to, or nothing for a workspace link. */
const dependencyId = (name: string, version: string) => {
  if (version.startsWith("link:")) {
    return;
  }
  const id = packageId(version);
  // An alias such as `typescript5: typescript@5.9.3` names its own package.
  return id.lastIndexOf("@") > 0 ? id : `${name}@${id}`;
};

const isCliImporter = (importer: string) =>
  importer === "." ||
  importer === "packages/cli" ||
  importer.startsWith("npm/");

/**
 * Extracts what a CLI install resolves from `pnpm-lock.yaml`: the root,
 * `packages/cli` and `npm/*` importers, and every package they reach through
 * dependencies, transitive ones included. The native CLI jobs install only
 * these (`pnpm install --filter @inth/cli...`).
 *
 * Each package counts by `name@version`, its `packages` entry (integrity,
 * engines, platforms) and its patch. Peer dependencies are not followed, and
 * the peer suffixes pnpm adds to versions are dropped: when another workspace
 * adds Next.js, pnpm resolves the optional `next` peer of a CLI dev tool to
 * it, which changes no package the CLI build uses.
 *
 * So a dependency change in an SDK or mobile workspace leaves the extracted
 * text unchanged. It neither busts the native CLI cache nor selects the
 * native CLI jobs in tools/ci/plan.ts.
 */
export const extractCliLockfileInputs = (lockfileText: string): string => {
  const sections = lockfileEntries(lockfileText);
  const section = (name: string) =>
    sections.get(name) ?? new Map<string, string[]>();
  const importers = section("importers");
  const packages = section("packages");
  const patches = section("patchedDependencies");
  // One package version can have several snapshots, one per peer context.
  const snapshots = new Map<string, string[]>();
  for (const [key, lines] of section("snapshots")) {
    const id = packageId(key);
    snapshots.set(id, [...(snapshots.get(id) ?? []), ...lines]);
  }

  const output: string[] = [];
  const pending: string[] = [];
  for (const importer of [...importers.keys()]
    .filter(isCliImporter)
    .toSorted((left, right) => left.localeCompare(right))) {
    for (const [name, version] of entryDependencies(
      importers.get(importer) ?? []
    )) {
      const id = dependencyId(name, version);
      output.push(`importer ${importer}: ${name} ${id ?? version}`);
      if (id !== undefined) {
        pending.push(id);
      }
    }
  }

  const reached = new Set<string>();
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    if (reached.has(id)) {
      continue;
    }
    reached.add(id);
    const peers = new Set(
      entryDependencies(packages.get(id) ?? [], peerFields).map(
        ([name]) => name
      )
    );
    for (const [name, version] of entryDependencies(snapshots.get(id) ?? [])) {
      const next = dependencyId(name, version);
      if (next !== undefined && !peers.has(name)) {
        pending.push(next);
      }
    }
  }

  for (const id of [...reached].toSorted((left, right) =>
    left.localeCompare(right)
  )) {
    output.push(
      `package ${id}`,
      ...(packages.get(id) ?? []),
      ...(patches.get(id) ?? [])
    );
  }
  return output.join("\n");
};

export interface CliCacheKeyOptions {
  root: string;
  env?: Record<string, string | undefined>;
}

export const computeCliCacheKey = ({
  root,
  env = {},
}: CliCacheKeyOptions): string => {
  const hash = createHash("sha256");

  const files = [
    ...walkFiles(root, "packages/cli", CLI_IGNORED_DIRS, CLI_IGNORED_PREFIXES),
    ...walkFiles(root, "npm", NPM_IGNORED_DIRS, []),
    ...walkFiles(root, "docs", new Set(["node_modules"]), []),
    ...walkFiles(root, "patches", new Set(), []),
  ];
  if (existsSync(path.join(root, ".node-version"))) {
    files.push(".node-version");
  }
  files.sort((a, b) => a.localeCompare(b));

  for (const relative of files) {
    hash.update(`file:${relative}\0`);
    hash.update(readFileSync(path.join(root, relative)));
    hash.update("\0");
  }

  const lockfilePath = path.join(root, "pnpm-lock.yaml");
  if (existsSync(lockfilePath)) {
    const extracted = extractCliLockfileInputs(
      readFileSync(lockfilePath, "utf-8")
    );
    hash.update("lockfile\0");
    hash.update(extracted);
    hash.update("\0");
  }

  const envKeys = ["SCRIPTC_CC", "SCRIPTC_TARGET", "ZIG_VERSION"] as const;
  for (const key of envKeys) {
    hash.update(`env:${key}=${env[key] ?? ""}\0`);
  }

  return hash.digest("hex").slice(0, 32);
};

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === import.meta.filename;

if (isMain) {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const digest = computeCliCacheKey({ env: process.env, root });
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `hash=${digest}\n`);
  }
  console.log(digest);
}
