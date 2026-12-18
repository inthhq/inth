// Checks that pull requests changing shipped package code include a valid
// Tegami release note for each affected product line, and never hand-edit
// generated CHANGELOG.md or publish-lock.yaml files.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { isPrivateSdkName } from "../../packages/sdk/shared/sdk-parts.ts";

export type ReleaseLine = "go" | "rust" | "cli" | "mobile" | "sdk";

interface ReleaseLineSpec {
  readonly changelogDir: string;
  readonly command: string;
  readonly group: string;
  readonly label: string;
}

export const RELEASE_LINES: Record<ReleaseLine, ReleaseLineSpec> = {
  cli: {
    changelogDir: ".tegami",
    command: "pnpm tegami",
    group: "group:inth",
    label: "CLI",
  },
  go: {
    changelogDir: ".tegami/go",
    command: "pnpm tegami:go",
    group: "go:github.com/inthhq/inth/packages/go",
    label: "Go SDK",
  },
  mobile: {
    changelogDir: ".tegami/react-native",
    command: "pnpm tegami:mobile",
    group: "group:mobile",
    label: "Mobile SDKs",
  },
  rust: {
    changelogDir: ".tegami/rust",
    command: "pnpm tegami:rust",
    group: "cargo:inth",
    label: "Rust SDK",
  },
  sdk: {
    changelogDir: ".tegami/sdk",
    command: "pnpm tegami:sdk",
    group: "group:sdk",
    label: "Web SDK",
  },
};

const AUTOMATED_BRANCH_PREFIXES = ["tegami/", "mirror/"] as const;

const NON_SHIPPED_SEGMENTS =
  /(?:^|\/)(?:__mocks__|__screenshots__|__tests__|Tests|consumer-smoke|docs|e2e|experiments|playground|scripts|src\/androidTest|src\/test|vendor)(?:\/|$)/u;

const NON_SHIPPED_FILES =
  /(?:\.(?:md|mdx|spec|spec-d|stories|test|test-d|type-test)\.[^/]+|\.(?:md|mdx)|\/readme\.json|\/vitest\.config\.[^/]+|\/tsconfig[^/]*\.json|\/CHANGELOG\.md)$/u;

const GENERATED_RELEASE_FILE =
  /(?:^|\/)CHANGELOG\.md$|^\.tegami\/(?:(?:sdk|react-native|go|rust)\/)?publish-lock\.yaml$/u;

const VALID_BUMPS = new Set(["major", "minor", "patch"]);

interface ParsedManifest {
  name?: string;
  private?: boolean;
}

/** Directories under `packages/sdk/` that the SDK release ships or bundles. */
export const readSdkShippedDirs = (root: string): Set<string> => {
  const dirs = new Set<string>(["packages/policies"]);
  const sdkRoot = path.join(root, "packages/sdk");
  if (!existsSync(sdkRoot)) {
    return dirs;
  }
  for (const entry of readdirSync(sdkRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }
    const manifestPath = path.join(sdkRoot, entry.name, "package.json");
    if (!existsSync(manifestPath)) {
      continue;
    }
    // SAFETY: workspace package.json is a JSON manifest object.
    const manifest = JSON.parse(
      readFileSync(manifestPath, "utf-8")
    ) as ParsedManifest;
    const name = manifest.name ?? "";
    const ships = manifest.private
      ? isPrivateSdkName(name)
      : name.startsWith("@inth/");
    if (ships) {
      dirs.add(`packages/sdk/${entry.name}`);
    }
  }
  return dirs;
};

const isShippedPath = (file: string): boolean =>
  !NON_SHIPPED_SEGMENTS.test(file) && !NON_SHIPPED_FILES.test(file);

const serverLine = (file: string): ReleaseLine | undefined => {
  if (file.startsWith("packages/go/") && !file.endsWith("_test.go")) {
    return "go";
  }
  if (
    file.startsWith("packages/rust/") &&
    !file.startsWith("packages/rust/tests/")
  ) {
    return "rust";
  }
  return undefined;
};

/** Which release line a shipped file belongs to, or `undefined` if none. */
export const releaseLineForFile = (
  file: string,
  sdkDirs: ReadonlySet<string>
): ReleaseLine | undefined => {
  if (!isShippedPath(file)) {
    return undefined;
  }
  if (
    file.startsWith("packages/cli/src/") ||
    file.startsWith("packages/cli/bin/") ||
    file === "packages/cli/package.json" ||
    file.startsWith("npm/")
  ) {
    return "cli";
  }
  if (
    file === "Package.swift" ||
    file.startsWith("packages/swift/Sources/") ||
    file.startsWith("packages/react-native/src/") ||
    file.startsWith("packages/react-native/ios/") ||
    file.startsWith("packages/react-native/android/") ||
    file === "packages/react-native/package.json" ||
    file.startsWith("packages/nitro-ui/src/") ||
    file.startsWith("packages/nitro-ui/ios/") ||
    file.startsWith("packages/nitro-ui/android/") ||
    file === "packages/nitro-ui/package.json" ||
    /^packages\/android\/[^/]+\/src\/main\//u.test(file) ||
    file === "packages/android/gradle.properties"
  ) {
    return "mobile";
  }
  for (const dir of sdkDirs) {
    if (file.startsWith(`${dir}/`)) {
      return "sdk";
    }
  }
  return serverLine(file);
};

/** Which release line a `.tegami/` markdown note belongs to, if any. */
export const releaseLineForNote = (file: string): ReleaseLine | undefined => {
  if (!file.endsWith(".md") || file.endsWith("/README.md")) {
    return undefined;
  }
  for (const line of ["go", "rust"] as const) {
    if (path.posix.dirname(file) === RELEASE_LINES[line].changelogDir) {
      return line;
    }
  }
  if (/^\.tegami\/sdk\/[^/]+\.md$/u.test(file)) {
    return "sdk";
  }
  if (/^\.tegami\/react-native\/[^/]+\.md$/u.test(file)) {
    return "mobile";
  }
  if (/^\.tegami\/[^/]+\.md$/u.test(file)) {
    return "cli";
  }
  return undefined;
};

export interface ParsedReleaseNote {
  body: string;
  packages: Record<string, string>;
}

const parsePackageEntry = (line: string): [string, string] | undefined => {
  const entry =
    /^\s+(?:"(?<dq>[^"]+)"|'(?<sq>[^']+)'|(?<bare>\S+))\s*:\s*["']?(?<bump>[a-z]+)["']?\s*$/u.exec(
      line
    );
  const name = entry?.groups?.dq ?? entry?.groups?.sq ?? entry?.groups?.bare;
  const bump = entry?.groups?.bump;
  return name && bump ? [name, bump] : undefined;
};

/** Parses a Tegami markdown note's YAML frontmatter and body without external deps. */
export const parseReleaseNote = (
  content: string
): ParsedReleaseNote | undefined => {
  const normalized = content.replaceAll("\r\n", "\n");
  const match = /^---\n(?<front>[\s\S]*?)\n---\n(?<body>[\s\S]*)$/u.exec(
    normalized
  );
  if (!match?.groups) {
    return undefined;
  }
  const packages: Record<string, string> = {};
  let inPackages = false;
  for (const line of match.groups.front.split("\n")) {
    if (/^\s*$/u.test(line) || /^\s*#/u.test(line)) {
      continue;
    }
    if (/^packages:\s*$/u.test(line)) {
      inPackages = true;
      continue;
    }
    if (!/^\s+/u.test(line)) {
      inPackages = false;
      continue;
    }
    const parsed = inPackages ? parsePackageEntry(line) : undefined;
    if (parsed) {
      const [name, bump] = parsed;
      packages[name] = bump;
    }
  }
  return { body: match.groups.body.trim(), packages };
};

export interface AuditReleaseNotesInput {
  branch?: string;
  files: readonly string[];
  readNote: (file: string) => string | undefined;
  sdkDirs: ReadonlySet<string>;
}

const isAutomatedBranch = (branch: string | undefined): boolean =>
  Boolean(
    branch &&
    AUTOMATED_BRANCH_PREFIXES.some((prefix) => branch.startsWith(prefix))
  );

const validateNoteContent = (
  file: string,
  line: ReleaseLine,
  content: string | undefined
): string | undefined => {
  if (content === undefined) {
    return undefined;
  }
  const spec = RELEASE_LINES[line];
  const parsed = parseReleaseNote(content);
  if (!parsed) {
    return `${file}: invalid Tegami frontmatter; expected YAML frontmatter with \`packages: { "${spec.group}": patch|minor|major }\``;
  }
  const bump = parsed.packages[spec.group];
  if (!bump || !VALID_BUMPS.has(bump)) {
    const found = Object.entries(parsed.packages)
      .map(([name, level]) => `${name}: ${level}`)
      .join(", ");
    return `${file}: expected \`"${spec.group}": patch | minor | major\` in frontmatter${found ? ` (found ${found})` : ""}`;
  }
  if (!parsed.body) {
    return `${file}: release note body is empty; add a user-facing summary heading and description`;
  }
  return undefined;
};

/** Checks changed files and note contents, returning actionable failure messages. */
export const auditReleaseNotes = (input: AuditReleaseNotesInput): string[] => {
  if (isAutomatedBranch(input.branch)) {
    return [];
  }
  const issues: string[] = [];
  const touchedLines = new Set<ReleaseLine>();
  const validNotes = new Set<ReleaseLine>();

  for (const file of input.files) {
    if (GENERATED_RELEASE_FILE.test(file)) {
      issues.push(
        `${file}: do not edit generated CHANGELOG.md or publish-lock.yaml by hand (Tegami updates them in Version Packages PRs)`
      );
      continue;
    }
    const noteLine = releaseLineForNote(file);
    if (noteLine) {
      const content = input.readNote(file);
      const noteIssue = validateNoteContent(file, noteLine, content);
      if (noteIssue) {
        issues.push(noteIssue);
      } else if (content !== undefined) {
        validNotes.add(noteLine);
      }
      continue;
    }
    const productLine = releaseLineForFile(file, input.sdkDirs);
    if (productLine) {
      touchedLines.add(productLine);
    }
  }

  for (const line of touchedLines) {
    if (!validNotes.has(line)) {
      const spec = RELEASE_LINES[line];
      issues.push(
        `Missing ${spec.label} release note: shipped files changed without a note in ${spec.changelogDir}/*.md declaring "${spec.group}" (run \`${spec.command}\`)`
      );
    }
  }

  return issues;
};

const gitChangedFiles = (range: string, cwd: string): string[] =>
  execFileSync("git", ["diff", "--no-renames", "--name-only", "-z", range], {
    cwd,
    encoding: "utf-8",
  })
    .split("\0")
    .filter(Boolean);

const readFileFromGit = (
  commit: string,
  file: string,
  cwd: string
): string | undefined => {
  try {
    return execFileSync("git", ["show", `${commit}:${file}`], {
      cwd,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return undefined;
  }
};

const readFileFromDisk = (root: string, file: string): string | undefined => {
  const fullPath = path.join(root, file);
  return existsSync(fullPath) ? readFileSync(fullPath, "utf-8") : undefined;
};

interface CliArgs {
  base?: string;
  commit?: string;
}

const parseCliArgs = (argv: readonly string[]): CliArgs => {
  let base: string | undefined;
  let commit: string | undefined;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--base" && argv[i + 1]) {
      base = argv[i + 1];
      i += 1;
    } else if (arg === "--commit" && argv[i + 1]) {
      commit = argv[i + 1];
      i += 1;
    }
  }
  return { base, commit };
};

if (import.meta.main) {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const { base, commit } = parseCliArgs(process.argv.slice(2));
  const branch = commit ? undefined : process.env.GITHUB_HEAD_REF;
  const diffRange = commit
    ? `${commit}^..${commit}`
    : `${base ?? process.env.CI_DIFF_BASE ?? "origin/main"}...HEAD`;
  const files = gitChangedFiles(diffRange, root);
  const issues = auditReleaseNotes({
    branch,
    files,
    readNote: (file) =>
      commit
        ? readFileFromGit(commit, file, root)
        : readFileFromDisk(root, file),
    sdkDirs: readSdkShippedDirs(root),
  });
  if (issues.length > 0) {
    console.error("Release note check failed:");
    for (const issue of issues) {
      console.error(`  - ${issue}`);
    }
    process.exit(1);
  }
  console.log("Release note check passed.");
}
