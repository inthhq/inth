// Tegami force-pushes even when a draft repeats the existing version commit.
// Compare with the main commit it drafted from, not the previous push. GitHub
// can replace a queued workflow when several changes merge in quick succession.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import path from "node:path";

import { RELEASE_LINES, releaseLineForNote } from "./check-release-notes.ts";
import type { ReleaseLine } from "./check-release-notes.ts";

const branches: Record<ReleaseLine, string> = {
  cli: "tegami/version-packages",
  go: "tegami/go-version-packages",
  mobile: "tegami/mobile-version-packages",
  rust: "tegami/rust-version-packages",
  sdk: "tegami/sdk-version-packages",
};

const bot = "github-actions[bot]";

interface Pull {
  head: { ref: string; repo: { full_name: string } | null; sha: string };
  title: string;
  user: { login: string };
}

const openPulls = (repository: string): Promise<Pull[]> => {
  const pulls: Pull[] = [];
  const signal = AbortSignal.timeout(10_000);
  const readPage = async (page: number): Promise<Pull[]> => {
    const response = await fetch(
      `https://api.github.com/repos/${repository}/pulls?base=main&state=open&per_page=100&page=${page}`,
      {
        headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` },
        signal,
      }
    );
    if (!response.ok) {
      throw new Error(`GitHub returned ${response.status}`);
    }
    pulls.push(...(await response.json()));
    return response.headers.get("link")?.includes('rel="next"')
      ? readPage(page + 1)
      : pulls;
  };
  return readPage(1);
};

const git = (root: string, ...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf-8", stdio: "pipe" });

// Only exclude known unrelated changes. Tegami reads the whole workspace
// graph, so even another product's manifest can change the version patch.
const affectsVersion = (file: string, line: ReleaseLine): boolean => {
  if (file.endsWith("/package.json") || file.endsWith("/CHANGELOG.md")) {
    return true;
  }
  if (file.startsWith(".tegami/")) {
    return path.posix.dirname(file) === RELEASE_LINES[line].changelogDir;
  }
  if (file.startsWith("packages/go/") || file.startsWith("packages/rust/")) {
    return file.startsWith(`packages/${line}/`);
  }
  if (file === "packages/sdk/docs/go/quickstart.mdx") {
    return line === "go";
  }
  if (/\.(?:md|mdx|(?:test|spec)\.[jt]sx?)$/u.test(file)) {
    return false;
  }
  if (/^packages\/(?:sdk|policies)\//u.test(file)) {
    return line === "sdk";
  }
  if (/^(?:packages\/cli|npm)\//u.test(file)) {
    return line === "cli";
  }
  if (
    file === "Package.swift" ||
    /^packages\/(?:android|nitro-ui|react-native|swift)\//u.test(file) ||
    /^internals\/fixtures\/(?:expo-dev|react-native-bare)\//u.test(file)
  ) {
    return line === "mobile";
  }
  return !(
    /^(?:\.agents|\.claude|apps|benchmarks|docs|examples|internals)\//u.test(
      file
    ) ||
    (file.startsWith(".github/workflows/") &&
      file !== ".github/workflows/version-packages.yml")
  );
};

const currentDraft = (
  root: string,
  line: ReleaseLine,
  notes: string[],
  pull: Pull
): boolean => {
  const [head, base, author, subject] = git(
    root,
    "log",
    "-1",
    "--format=%H%n%P%n%an%n%s",
    `refs/remotes/origin/${branches[line]}`
  ).split("\n");
  if (
    head !== pull.head.sha ||
    author !== bot ||
    subject !== `Version Packages (${line})` ||
    subject !== pull.title ||
    !base ||
    base.includes(" ")
  ) {
    return false;
  }
  git(root, "merge-base", "--is-ancestor", base, "HEAD");
  const diff = ["diff", "--name-only", "--no-renames", "-z", base];
  const consumed = new Set(
    git(root, ...diff, head, "--diff-filter=D").split("\0")
  );
  if (!notes.every((note) => consumed.has(note))) {
    return false;
  }
  const outputs = new Set(git(root, ...diff, head).split("\0"));
  if (
    !outputs.has(`${RELEASE_LINES[line].changelogDir}/publish-lock.yaml`) ||
    git(root, ...diff, "HEAD")
      .split("\0")
      .some((file) => file && (outputs.has(file) || affectsVersion(file, line)))
  ) {
    return false;
  }
  // A rename or file/directory conflict can involve different paths. A failed
  // merge or missing object falls back to a fresh draft without touching HEAD.
  git(root, "merge-tree", "--write-tree", "HEAD", head);
  return true;
};

export const planVersions = async (
  root: string,
  repository: string,
  manual: boolean,
  lookup = openPulls
) => {
  const plan = {
    cli: false,
    go: false,
    mobile: false,
    rust: false,
    sdk: false,
  };
  const pending = git(
    root,
    "ls-tree",
    "-rz",
    "--name-only",
    "HEAD",
    "--",
    ".tegami"
  )
    .split("\0")
    .filter(releaseLineForNote);
  const pulls =
    manual || !pending.length
      ? []
      : await lookup(repository).catch(() => {
          console.warn(
            "Could not list open version PRs. Running Tegami for all pending notes."
          );
          return [];
        });
  for (const line of ["cli", "go", "mobile", "rust", "sdk"] as const) {
    const notes = pending.filter((file) => releaseLineForNote(file) === line);
    if (!notes.length) {
      continue;
    }
    plan[line] = true;
    try {
      const pull = pulls.find(
        (pr) =>
          pr.head.ref === branches[line] &&
          pr.head.repo?.full_name === repository &&
          pr.user.login === bot
      );
      if (pull && currentDraft(root, line, notes, pull)) {
        plan[line] = false;
      }
    } catch {
      console.warn(`Could not verify the ${line} draft. Running Tegami.`);
    }
  }
  return plan;
};

if (import.meta.main) {
  const { GITHUB_OUTPUT, GITHUB_REPOSITORY, GITHUB_EVENT_NAME } = process.env;
  if (!GITHUB_OUTPUT || !GITHUB_REPOSITORY) {
    throw new Error("Run this planner in the Version Packages workflow.");
  }
  const root = process.cwd();
  const plan = await planVersions(
    root,
    GITHUB_REPOSITORY,
    GITHUB_EVENT_NAME === "workflow_dispatch"
  );
  const servers = (["go", "rust"] as const).filter((line) => plan[line]);
  const outputs = {
    servers: JSON.stringify(servers),
    sha: git(root, "rev-parse", "HEAD").trim(),
    ...plan,
  };
  for (const [key, value] of Object.entries(outputs)) {
    console.log(`${key}=${value}`);
    appendFileSync(GITHUB_OUTPUT, `${key}=${value}\n`);
  }
}
