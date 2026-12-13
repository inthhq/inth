import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { tegami } from "tegami";
import type { TegamiPlugin } from "tegami";
import { runCli } from "tegami/cli";
import { github } from "tegami/plugins/github";

import { nativePackages, prepareRelease } from "./prepare-release.ts";

const nativeRelease: TegamiPlugin = {
  async applyDraft(draft) {
    // Tegami applies ignore to the release graph, but its npm plugin writes
    // every manifest in its own graph, replacing the SDK's tabs with spaces.
    const npmGraph = this.npm?.graph;
    if (npmGraph) {
      for (const pkg of npmGraph.packages.values()) {
        if (!this.graph.get(pkg.id)) {
          npmGraph.packages.delete(pkg.name);
          npmGraph.packagesByPath.delete(pkg.path);
        }
      }
    }
    const [cli] = this.graph.getByName("@inth/cli");
    if (!cli) {
      throw new Error("The @inth/cli workspace package is missing.");
    }
    const version = draft.getPackageDraft(cli.id)?.bumpVersion(cli);
    if (version) {
      await writeFile(
        path.join(cli.path, "src/version.ts"),
        `// Tegami updates this constant with the package manifests.\nexport const VERSION = ${JSON.stringify(version)};\n`
      );
    }
  },
  async beforePublishAll() {
    await prepareRelease(this.cwd);
  },
  enforce: "pre",
  name: "native-release",
  publishPreflight({ pkg }) {
    if (pkg.name !== "@inth/cli") {
      return;
    }
    return {
      shouldPublish: true,
      wait: nativePackages.flatMap((name) =>
        this.graph.getByName(`@inth/${name}`).map((native) => native.id)
      ),
    };
  },
};

// Only the CLI and its native packages release from here. The SDK and
// mobile packages are named @inth too, but have their own release lines and
// must not publish from here. Tegami tests each pattern against the name and
// against the id, which is the name behind a manager prefix such as "npm:".
export const releaseIgnore = [
  "inth",
  new RegExp(
    `^(?!(?:[a-z]+:)?@inth\\/(?:${["cli", ...nativePackages].join("|")})$)`,
    "u"
  ),
];

const publishRepo = "inthhq/inth";

export const createRelease = (
  cwd = fileURLToPath(new URL("../../../", import.meta.url))
) => {
  const targetRepo = process.env.GITHUB_REPOSITORY || publishRepo;
  const isPublishRepo = targetRepo === publishRepo;
  return tegami({
    cwd,
    groups: {
      inth: { npm: { distTag: "latest" }, syncBump: true, syncGitTag: true },
    },
    ignore: releaseIgnore,
    npm: {
      client: "pnpm",
      trustedPublish: { provider: "github", workflow: "release.yml" },
      updateLockFile: true,
    },
    packages: (pkg) =>
      ["cli", ...nativePackages].some((name) => pkg.name === `@inth/${name}`)
        ? { group: "inth" }
        : undefined,
    plugins: [
      nativeRelease,
      github({
        createTags: isPublishRepo,
        release: isPublishRepo,
        repo: targetRepo,
        versionPr: isPublishRepo
          ? false
          : {
              base: "main",
              commit: (opts) =>
                opts.type === "version-packages"
                  ? { title: "Version Packages (cli)" }
                  : undefined,
              create: () => ({ title: "Version Packages (cli)" }),
            },
      }),
    ],
  });
};

if (import.meta.main) {
  const release = createRelease();
  if (process.argv[2] === "status") {
    // Prints pending, success or none. release.yml builds and signs the native
    // packages only for pending, the one status that publishes. Unlike
    // check-publish, a failed check exits non-zero instead of reading as none.
    const { status } = await release.getPublishStatus();
    console.log(status);
  } else {
    await runCli(release);
  }
}
