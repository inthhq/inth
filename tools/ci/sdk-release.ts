// Tegami for the SDK: the @inth packages in packages/sdk. The public ones
// publish to npm. The private @inth/sdk-* parts never publish, but take every
// version bump, because each build writes its version into the code @inth/sdk
// ships. Run it as `pnpm tegami:sdk <command>`; the publish workflow runs
// `pnpm tegami:sdk publish` when a lock is pending. See .tegami/sdk/README.md.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { tegami } from "tegami";
import type { TegamiPlugin } from "tegami";
import { createCli } from "tegami/cli";
import { github } from "tegami/plugins/github";

import { isPrivateSdkName } from "../../packages/sdk/shared/sdk-parts.ts";

type Dependencies = Record<string, string>;

/** The repository that publishes the SDK, as GitHub and npm name it. */
export const sdkRepo = "inthhq/inth";

export interface Manifest {
  name: string;
  version?: string;
  private?: boolean;
  publishConfig?: { access?: string; tag?: string };
  imports?: unknown;
  repository?: { url?: string };
  files?: string[];
  main?: string;
  module?: string;
  types?: string;
  exports?: unknown;
  dependencies?: Dependencies;
  peerDependencies?: Dependencies;
  optionalDependencies?: Dependencies;
  devDependencies?: Dependencies;
}

export const readManifest = (dir: string): Manifest =>
  JSON.parse(readFileSync(path.join(dir, "package.json"), "utf-8"));

/**
 * Every package the SDK release versions, as directory and manifest: the
 * public @inth packages and the private parts @inth/sdk ships. Other private
 * packages, such as @inth/build-shared, keep their own version.
 */
export const sdkPackages = (root: string) => {
  const directory = path.join(root, "packages/sdk");
  return readdirSync(directory, { withFileTypes: true })
    .map((entry) => path.join(directory, entry.name))
    .filter((dir) => existsSync(path.join(dir, "package.json")))
    .map((dir) => ({ dir, manifest: readManifest(dir) }))
    .filter(({ manifest }) =>
      manifest.private
        ? isPrivateSdkName(manifest.name)
        : manifest.name.startsWith("@inth/")
    );
};

// Tegami rewrites every workspace package.json with two spaces. The SDK
// keeps tabs and sorted keys, which `pnpm sdk:fmt:check` enforces.
const formatManifests: TegamiPlugin = {
  applyDraft() {
    execFileSync("pnpm", ["sdk:fmt"], { cwd: this.cwd, stdio: "inherit" });
  },
  enforce: "post",
  name: "sdk-format-manifests",
};

export const createSdkRelease = (
  cwd = fileURLToPath(new URL("../../", import.meta.url))
) => {
  const packages = sdkPackages(cwd);
  const names = packages.map(({ manifest }) => manifest.name);
  const targetRepo = process.env.GITHUB_REPOSITORY || sdkRepo;
  const isPublishRepo = targetRepo === sdkRepo;
  return tegami({
    changelogDir: ".tegami/sdk",
    cwd,
    // Stable SDK releases publish to the `latest` dist-tag.
    groups: {
      sdk: { npm: { distTag: "latest" }, syncBump: true, syncGitTag: true },
    },
    // Tegami tests each pattern against the name and the id ("npm:<name>").
    ignore: [
      new RegExp(
        `^(?!(?:[a-z]+:)?(?:${names.map((name) => name.replace("/", "\\/")).join("|")})$)`,
        "u"
      ),
    ],
    npm: {
      // syncBump moves the SDK packages together. Nothing else follows them.
      bumpDep: () => false,
      client: "pnpm",
      trustedPublish: { provider: "github", workflow: "release-sdk.yml" },
      updateLockFile: true,
    },
    packages: (pkg) =>
      names.includes(pkg.name) ? { group: "sdk" } : undefined,
    plugins: [
      formatManifests,
      github({
        createTags: isPublishRepo,
        release: isPublishRepo,
        repo: targetRepo,
        versionPr: isPublishRepo
          ? false
          : {
              base: "main",
              branch: "tegami/sdk-version-packages",
              commit: (opts) =>
                opts.type === "version-packages"
                  ? { title: "Version Packages (sdk)" }
                  : undefined,
              create: () => ({ title: "Version Packages (sdk)" }),
            },
      }),
    ],
  });
};

/**
 * The Tegami command `release` runs. `tegami ci` drafts a new version before
 * it publishes, so a pending release is finished first. `--dry-run` passes
 * through, and only `publish` accepts it.
 */
export const releaseArgv = (status: string, args: string[]) => [
  status === "pending" ? "publish" : "ci",
  ...args,
];

if (import.meta.main) {
  const release = createSdkRelease();
  const [command = "", ...args] = process.argv.slice(2);
  let argv = process.argv.slice(2);
  if (command === "status") {
    // Prints pending, success or none. release-sdk.yml builds and packs the
    // packages only for pending, the one status `release` publishes from.
    const { status } = await release.getPublishStatus();
    console.log(status);
  } else {
    if (command === "release") {
      // A failed status check throws here, so the run fails before versioning.
      const { status } = await release.getPublishStatus();
      argv = releaseArgv(status, args);
    }
    await createCli(release).parseAsync(argv);
  }
}
