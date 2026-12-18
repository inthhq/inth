import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { tegami } from "tegami";
import type { TegamiPlugin } from "tegami";
import { createCli } from "tegami/cli";
import { cargo, CargoPublishTask } from "tegami/plugins/cargo";
import { github } from "tegami/plugins/github";
import { go, GoPackage } from "tegami/plugins/go";

import { RELEASE_LINES } from "./check-release-notes.ts";

type Server = "go" | "rust";
const publicRepo = "inthhq/inth";

// crates.io rejects anonymous requests from Node's default fetch client.
const registered = async (suffix: string) => {
  const response = await fetch(
    `https://crates.io/api/v1/crates/inth${suffix}`,
    {
      headers: {
        "User-Agent": "Inth-release-check (https://github.com/inthhq/inth)",
      },
      signal: AbortSignal.timeout(15_000),
    }
  );
  if (response.status === 404) {
    return false;
  }
  if (response.status !== 200) {
    throw new Error(`Crates.io lookup failed with HTTP ${response.status}`);
  }
  return true;
};

export const checkCrateName = async () => {
  if (await registered("")) {
    throw new Error(
      "The inth crate already exists. Check its owners before publishing."
    );
  }
};

class InthCargoPublish extends CargoPublishTask {
  override async status() {
    return (await registered(`/${this.pkg.version}`))
      ? undefined
      : ("pending" as const);
  }

  override async publish() {
    // A previous upload may have succeeded before GitHub created the tag.
    if (
      process.env.RELEASE_MODE === "publish" &&
      (await registered(`/${this.pkg.version}`))
    ) {
      return { type: "skipped" as const };
    }
    const result = await super.publish();
    if (result.type === "skipped" && process.env.RELEASE_MODE === "claim") {
      throw new Error(
        "The crate was already published. Check ownership before tagging."
      );
    }
    return result;
  }
}

const rust: TegamiPlugin = {
  ...cargo(),
  publishTasks({ plan }) {
    const pkg = this.cargo?.graph.packages.get("inth");
    if (pkg && plan.getPackagesToPublish().includes(pkg)) {
      return new InthCargoPublish(pkg);
    }
  },
};

const goVersion = (dir: string) => {
  const source = readFileSync(path.join(dir, "client.go"), "utf-8");
  const version = /^const Version = "(?<version>[^"]+)"$/mu.exec(source)?.groups
    ?.version;
  if (!version) {
    throw new Error("Missing Go SDK version");
  }
  return version;
};

const syncGoVersion = (dir: string, version: string) => {
  const previous = goVersion(dir);
  const pinnedVersion = new RegExp(`\\bv${RegExp.escape(previous)}\\b`, "gu");
  for (const file of ["README.md", "../sdk/docs/go/quickstart.mdx"]) {
    const target = path.join(dir, file);
    const text = readFileSync(target, "utf-8");
    if (!text.includes(`github.com/inthhq/inth/packages/go@v${previous}`)) {
      throw new Error(`Missing pinned Go install in ${file}`);
    }
    writeFileSync(target, text.replaceAll(pinnedVersion, `v${version}`));
  }
  const client = path.join(dir, "client.go");
  writeFileSync(
    client,
    readFileSync(client, "utf-8").replace(
      `const Version = "${previous}"`,
      `const Version = "${version}"`
    )
  );
};

const serverVersions = (line: Server): TegamiPlugin => {
  const id = RELEASE_LINES[line].group;
  return {
    afterPreflight({ plan }) {
      if (plan.getPackagesToPublish().length !== 1) {
        throw new Error(`Expected a publishable ${id} package`);
      }
    },
    applyDraft() {
      const pkg = this.graph.get(id);
      if (pkg instanceof GoPackage) {
        syncGoVersion(this.cwd, pkg.version);
      }
    },
    async beforePublishAll({ plan }) {
      if (plan.options.dryRun) {
        return;
      }
      const {
        GITHUB_REPOSITORY,
        GITHUB_REF,
        GITHUB_EVENT_NAME,
        RELEASE_VERSION,
        RELEASE_MODE,
      } = process.env;
      if (
        GITHUB_REPOSITORY !== publicRepo ||
        GITHUB_REF !== "refs/heads/main" ||
        GITHUB_EVENT_NAME !== "workflow_dispatch" ||
        RELEASE_VERSION !== this.graph.get(id)?.version ||
        !process.env.GITHUB_TOKEN ||
        process.env.RELEASE_ENABLED !== "true"
      ) {
        throw new Error(
          "Publishing requires an enabled manual release on public main with the reviewed version."
        );
      }
      if (RELEASE_MODE === "claim" && line === "rust") {
        await checkCrateName();
      } else if (RELEASE_MODE !== "publish") {
        throw new Error("Choose a valid release mode.");
      }
      if (line === "rust" && !process.env.CARGO_REGISTRY_TOKEN) {
        throw new Error("Missing crates.io publish credential.");
      }
    },
    enforce: "post",
    initDraft() {
      // Both SDKs already report the first candidate. Draft the initial minor
      // bump from zero so the first lock publishes that exact version.
      if (!existsSync(this.lockPath)) {
        const pkg = this.graph.get(id);
        if (pkg instanceof GoPackage) {
          pkg.setVersion("0.0.0");
        } else {
          this.cargo?.graph.packages.get("inth")?.setVersion("0.0.0");
        }
      }
    },
    initPublishLock({ lock }) {
      lock.write("server:version", this.graph.get(id)?.version);
    },
    initPublishPlan({ lock, plan }) {
      const entry = plan.packages.get(id);
      const version = this.graph.get(id)?.version;
      if (
        !entry?.updated ||
        !version ||
        version !== lock.read("server:version") ||
        (line === "go" && version !== goVersion(this.cwd))
      ) {
        throw new Error(`The ${line} release lock does not match the SDK`);
      }
      if (
        process.env.RELEASE_VERSION &&
        process.env.RELEASE_VERSION !== version
      ) {
        throw new Error(`Expected ${version} for the reviewed ${line} release`);
      }
      // Tegami runs inside the module, but Go resolves tags from the Git root.
      entry.git = {
        tag: line === "go" ? `packages/go/v${version}` : `rust@${version}`,
      };
    },
    name: "server-versions",
    resolve() {
      const pkg = this.graph.get(id);
      if (!pkg || this.graph.getPackages().length !== 1) {
        throw new Error(`Expected only ${id} in ${this.cwd}`);
      }
      // The source repo has no public Go tags. Use the version sent on the wire.
      if (pkg instanceof GoPackage) {
        pkg.setVersion(goVersion(this.cwd));
      }
    },
  };
};

export const createServerRelease = (
  line: Server,
  root = fileURLToPath(new URL("../../", import.meta.url))
) => {
  const repo = process.env.GITHUB_REPOSITORY;
  const publish = repo === publicRepo;
  const title = `Version Packages (${line})`;
  return tegami({
    changelogDir: path.join(root, RELEASE_LINES[line].changelogDir),
    cwd: path.join(root, "packages", line),
    plugins: [
      line === "go" ? go({ updateLockFile: false }) : rust,
      serverVersions(line),
      github({
        createTags: publish,
        release: publish,
        repo,
        versionPr: publish
          ? false
          : {
              base: "main",
              branch: `tegami/${line}-version-packages`,
              commit: () => ({ title }),
              create: () => ({ title }),
            },
      }),
    ],
  });
};

if (import.meta.main) {
  const [line, ...args] = process.argv.slice(2);
  if (line !== "go" && line !== "rust") {
    throw new Error("Choose go or rust");
  }
  const release = createServerRelease(line);
  if (args[0] === "status") {
    const { status } = await release.getPublishStatus();
    console.log(status);
  } else if (args[0] === "verify") {
    const { status } = await release.getPublishStatus();
    if (!process.env.RELEASE_VERSION || status === "none") {
      throw new Error(
        "Specify a reviewed version and merge the version PR before releasing."
      );
    }
    const draft = await release.draft();
    if (draft.hasPending()) {
      throw new Error(
        "Unversioned changes remain. Review the release notes before publishing."
      );
    }
    await release.publish({ dryRun: true });
    console.log(`Verified ${line} ${process.env.RELEASE_VERSION} (${status})`);
  } else if (line === "rust" && args[0] === "check-name") {
    await checkCrateName();
    console.log(
      "Crates.io has no inth crate. Only the first publish secures the name."
    );
  } else {
    await createCli(release).parseAsync(args);
  }
}
