import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

import { fullPlan, readWorkspaces } from "../plan.ts";
import { SDK_TEST_GROUPS } from "./ci.config.ts";
import {
  createToolContext,
  installAndroidSdk,
  installBrowsers,
  installCmake,
  installOsPackages,
  installTini,
  installZig,
  logPhase,
  REPOSITORY_ROOT,
  runCommand,
  runParallel,
  runReaped,
  turboTestCacheMissCount,
} from "./toolchain.ts";
import type { NamedPhase, ToolContext } from "./toolchain.ts";

export const parsePositiveIntEnv = (
  value: string | undefined,
  fallback: number
): number => {
  if (!value || !/^[0-9]+$/u.test(value)) {
    return fallback;
  }
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : fallback;
};

export const parseSlice = (
  slice: string
): { index: number; total: number } | undefined => {
  const match = /^(?<index>[0-9]+)\/(?<total>[0-9]+)$/u.exec(slice);
  if (!match?.groups?.index || !match.groups.total) {
    return undefined;
  }
  const index = Number(match.groups.index);
  const total = Number(match.groups.total);
  if (
    !Number.isInteger(index) ||
    !Number.isInteger(total) ||
    total < 1 ||
    index < 1 ||
    index > total
  ) {
    return undefined;
  }
  return { index, total };
};

export const sliceTargets = (
  targetsCsv: string,
  slice: { index: number; total: number }
): string => {
  const targets = targetsCsv.split(",").filter(Boolean);
  return targets
    .filter((_, idx) => idx % slice.total === slice.index - 1)
    .join(",");
};

const runCliNative = async (ctx: ToolContext): Promise<void> => {
  await runParallel([
    {
      name: "dnf",
      run: () =>
        installOsPackages({
          dnf: [
            "clang",
            "make",
            "zlib-devel",
            "libsecret",
            "gnome-keyring",
            "dbus",
            "dbus-x11",
            "procps-ng",
          ],
        }),
    },
    { name: "zig", run: () => installZig(ctx) },
    { name: "cmake", run: () => installCmake(ctx) },
    {
      name: "tini",
      run: async () => {
        await installTini(ctx);
      },
    },
    {
      name: "docker-pull:debian-12",
      run: () => runCommand("docker", ["pull", "-q", "debian:12-slim"]),
    },
  ]);

  // Spread ctx.env() AFTER base env so Zig and CMake bin directories are on PATH
  const env: NodeJS.ProcessEnv = {
    ...ctx.env(),
    SCRIPTC_BUILD_JOBS: String(availableParallelism()),
    // Pin the Linux ABI instead of inheriting the image's newer glibc
    SCRIPTC_CC: "zigcc",
    SCRIPTC_TARGET: "x86_64-linux-gnu.2.36",
  };

  const testStart = Date.now();
  await runReaped(
    ctx,
    "dbus-run-session",
    [
      "--",
      "sh",
      "-c",
      'printf "test-only\\n" | gnome-keyring-daemon --unlock --components=secrets >/dev/null; pnpm --filter @inth/cli test && pnpm --filter @inth/cli test:package',
    ],
    { env }
  );
  logPhase("cli:native-tests", testStart);

  const artifactsDir = path.join(REPOSITORY_ROOT, "packages/cli/artifacts");
  const buildDir = path.join(REPOSITORY_ROOT, "packages/cli/build");
  const tarball = readdirSync(artifactsDir).find(
    (entry) => entry.startsWith("inth-cli-linux-") && entry.endsWith(".tgz")
  );
  const nativeDir = readdirSync(buildDir).find((entry) => {
    if (!entry.startsWith("native-linux-")) {
      return false;
    }
    return statSync(path.join(buildDir, entry)).isDirectory();
  });
  if (!tarball || !nativeDir) {
    throw new Error(
      `Missing native CLI artifacts in ${artifactsDir} or ${buildDir}`
    );
  }

  const glibcStart = Date.now();
  await runCommand(
    "sh",
    [
      "packages/cli/scripts/test-linux-baseline.sh",
      path.join("packages/cli/artifacts", tarball),
      path.join("packages/cli/build", nativeDir),
    ],
    { env }
  );
  logPhase("cli:glibc-baseline", glibcStart);
};

const runSdkScripts = async (): Promise<void> => {
  const setupStart = Date.now();
  await installOsPackages({ apt: ["gnupg", "zip", "unzip"] });
  logPhase("apt:sdk-scripts", setupStart);

  const testStart = Date.now();
  await runCommand("pnpm", ["sdk:test:scripts"]);
  logPhase("sdk:test:scripts", testStart);

  // NitroUI ships its own copy of the Swift sources; fail when it drifts from packages/swift.
  const nitroStart = Date.now();
  await runCommand("bun", [
    "packages/nitro-ui/scripts/sync-vendored-swift.ts",
    "--check",
  ]);
  logPhase("nitro-ui:vendored-swift", nitroStart);
};

const runSdkCoreTest = async (ctx: ToolContext): Promise<void> => {
  if (SDK_TEST_GROUPS.core.length !== 1) {
    throw new Error(
      `Expected SDK_TEST_GROUPS.core to contain exactly 1 workspace, found ${SDK_TEST_GROUPS.core.length}.`
    );
  }
  const [coreDir] = SDK_TEST_GROUPS.core;
  const maxWorkers = Math.max(2, Math.min(8, availableParallelism()));
  const env: NodeJS.ProcessEnv = {
    ...ctx.env(),
    NODE_OPTIONS: "--max-old-space-size=6144",
  };
  await installTini(ctx);
  const testStart = Date.now();
  // Pass --maxWorkers explicitly so base-config.ts's TURBO_HASH/4 cap does not
  // throttle this dedicated single-package container, keeping the full
  // aggregate 65% coverage threshold intact without per-shard threshold drift.
  await runReaped(
    ctx,
    "pnpm",
    ["--filter", `./${coreDir}`, "run", "test", `--maxWorkers=${maxWorkers}`],
    { env }
  );
  logPhase("sdk-core:test", testStart);
};

const isNonCoreSdkTestGroup = (
  value: string
): value is Exclude<keyof typeof SDK_TEST_GROUPS, "core"> =>
  value !== "core" && Object.hasOwn(SDK_TEST_GROUPS, value);

const runSdkTestsGroup = async (
  ctx: ToolContext,
  groupName: string
): Promise<void> => {
  if (!isNonCoreSdkTestGroup(groupName)) {
    const valid = Object.keys(SDK_TEST_GROUPS)
      .filter((key) => key !== "core")
      .join(", ");
    throw new Error(
      `Unknown sdk-tests group "${groupName}". Expected one of: ${valid}.`
    );
  }
  const directories = SDK_TEST_GROUPS[groupName];
  const filters = directories.map((dir) => `--filter=./${dir}`);
  const env: NodeJS.ProcessEnv = {
    ...ctx.env(),
    NODE_OPTIONS: "--max-old-space-size=6144",
  };

  if (groupName === "frameworks") {
    // @inth/svelte's tests import a SvelteKit doc snippet whose tsconfig
    // extends $app/tsconfig, which only `svelte-kit sync` writes.
    const syncStart = Date.now();
    await runCommand(
      "pnpm",
      [
        "--dir",
        "internals/doc-snippets/sveltekit",
        "exec",
        "svelte-kit",
        "sync",
      ],
      { env }
    );
    logPhase("svelte-kit:sync", syncStart);
  }

  const misses = await turboTestCacheMissCount(filters, env);
  if (misses > 0) {
    await runParallel([
      { name: "playwright", run: installBrowsers },
      {
        name: "tini",
        run: async () => {
          await installTini(ctx);
        },
      },
    ]);
  } else {
    console.log(
      `[ci] All sdk-tests:${groupName} tasks are cached; skipping Playwright install`
    );
    await installTini(ctx);
  }

  // On ci:cpus:8, react runs 3 browser-heavy packages concurrently (so
  // concurrency=3 matches its 3 workspaces), while frameworks/packages mix
  // lighter jsdom suites with Chromium suites and sustain concurrency=4.
  const concurrency = groupName === "react" ? "3" : "4";
  const testStart = Date.now();
  await runReaped(
    ctx,
    "pnpm",
    [
      "turbo",
      "run",
      "test",
      `--concurrency=${concurrency}`,
      "--continue",
      ...filters,
    ],
    { env }
  );
  logPhase(`sdk-tests:${groupName}`, testStart);
};

const runSdkWorkspaceTests = async (ctx: ToolContext): Promise<void> => {
  const plan = fullPlan(readWorkspaces(REPOSITORY_ROOT), ["sdk"]);
  const filters = plan.sdkWorkspaceTests.map((dir) => `--filter=./${dir}`);
  if (filters.length === 0) {
    throw new Error("Planner returned no sdkWorkspaceTests targets");
  }
  const env: NodeJS.ProcessEnv = {
    ...ctx.env(),
    NODE_OPTIONS: "--max-old-space-size=6144",
  };

  const misses = await turboTestCacheMissCount(filters, env);
  if (misses > 0) {
    await runParallel([
      { name: "playwright", run: installBrowsers },
      {
        name: "tini",
        run: async () => {
          await installTini(ctx);
        },
      },
    ]);
  } else {
    console.log(
      "[ci] All sdkWorkspaceTests tasks are cached; skipping Playwright install"
    );
    await installTini(ctx);
  }

  const testStart = Date.now();
  await runReaped(
    ctx,
    "pnpm",
    ["turbo", "run", "test", "--concurrency=4", "--continue", ...filters],
    { env }
  );
  logPhase("sdk-workspace-tests", testStart);
};

export interface BrowserSelection {
  kind: string;
  parityPart: string;
  parityStoryShard: string;
  slice: { index: number; total: number } | undefined;
}

export const parseBrowserSelection = (
  args: readonly string[]
): BrowserSelection => {
  const [kind, second, third] = args;
  if (!kind) {
    throw new Error(
      "Usage: node tools/ci/vercel-ci/run.ts browser <kind> [slice|rest|stories <i/n>]"
    );
  }

  if (kind === "parity") {
    if (second === "stories") {
      if (!third || !parseSlice(third)) {
        throw new Error(
          "Usage: node tools/ci/vercel-ci/run.ts browser parity stories <i/n>"
        );
      }
      return {
        kind,
        parityPart: second,
        parityStoryShard: third,
        slice: undefined,
      };
    }
    if (second === "rest") {
      return {
        kind,
        parityPart: second,
        parityStoryShard: "",
        slice: undefined,
      };
    }
    throw new Error(
      `Invalid browser parity part "${second ?? ""}". Expected "rest" or "stories <i/n>".`
    );
  }

  if (second) {
    const slice = parseSlice(second);
    if (!slice) {
      throw new Error(
        `Invalid browser slice "${second}". Expected <i/n> with 1 <= i <= n.`
      );
    }
    return { kind, parityPart: "", parityStoryShard: "", slice };
  }

  return { kind, parityPart: "", parityStoryShard: "", slice: undefined };
};

const runBrowser = async (
  ctx: ToolContext,
  args: readonly string[]
): Promise<void> => {
  const { kind, parityPart, parityStoryShard, slice } =
    parseBrowserSelection(args);

  const plan = fullPlan(readWorkspaces(REPOSITORY_ROOT), ["sdk"]);
  const group = plan.browser.find((entry) => entry.kind === kind);
  if (!group) {
    throw new Error(`The planner has no browser group named "${kind}".`);
  }
  const targets = slice ? sliceTargets(group.targets, slice) : group.targets;
  if (!targets) {
    const suffix = slice ? ` (slice ${slice.index}/${slice.total})` : "";
    throw new Error(
      `browser:${kind}${suffix} resolved zero assigned targets; fix shard count in tools/ci/vercel-ci/ci.config.ts.`
    );
  }

  const env: NodeJS.ProcessEnv = {
    ...ctx.env(),
    CI_INTEGRATION: kind,
    CI_PARITY_PART: parityPart,
    CI_TARGETS: targets,
    COMPAT_PRINT_SERVER_LOGS: kind === "compat" ? "1" : "",
    NODE_OPTIONS: "--max-old-space-size=6144",
    PARITY_STORY_SHARD: parityStoryShard,
    PARITY_WORKERS: String(parsePositiveIntEnv(process.env.PARITY_WORKERS, 2)),
  };

  const phases: NamedPhase[] = [
    { name: "playwright", run: installBrowsers },
    {
      name: "tini",
      run: async () => {
        await installTini(ctx);
      },
    },
  ];
  if (kind !== "parity" && kind !== "styles") {
    phases.push({
      name: "sdk-builds",
      run: () =>
        runCommand(
          "pnpm",
          [
            "turbo",
            "run",
            "build",
            "--concurrency=4",
            "--filter=./packages/sdk/*",
          ],
          { env }
        ),
    });
  }
  await runParallel(phases);

  const testStart = Date.now();
  console.log(`[ci] browser (${kind}): ${targets}`);
  await runReaped(ctx, "bun", ["scripts/ci-browser.ts"], { env });
  logPhase(`browser:${kind}`, testStart);
};

const runReactNative = async (): Promise<void> => {
  const buildStart = Date.now();
  await runCommand("pnpm", [
    "turbo",
    "run",
    "build",
    "check-types",
    "test",
    "--concurrency=4",
    "--continue",
    "--filter=./packages/react-native",
    "--filter=./benchmarks/mobile",
    "--filter=./internals/doc-snippets/expo",
    "--filter=./internals/fixtures/expo-dev",
    "--filter=./internals/fixtures/react-native-bare",
  ]);
  logPhase("react-native:turbo", buildStart);

  const autolinkStart = Date.now();
  await runCommand("bun", ["scripts/react-native-autolink.ts"]);
  logPhase("react-native:autolink", autolinkStart);
};

const runReactNativeCompat = async (cell: string): Promise<void> => {
  if (!cell) {
    throw new Error(
      "Usage: node tools/ci/vercel-ci/run.ts react-native-compat <cell>"
    );
  }
  const buildStart = Date.now();
  await runCommand("pnpm", [
    "turbo",
    "run",
    "build",
    "--filter=./packages/react-native",
  ]);
  logPhase("react-native:build", buildStart);

  const outDir = mkdtempSync(path.join(tmpdir(), "inth-mobile-compat-"));
  const compatStart = Date.now();
  try {
    await runCommand("bun", [
      "scripts/mobile-compatibility.ts",
      "--cell",
      cell,
      "--output",
      path.join(outDir, "mobile-compatibility"),
    ]);
  } finally {
    rmSync(outDir, { force: true, recursive: true });
  }
  logPhase(`react-native-compat:${cell}`, compatStart);
};

const runAndroid = async (ctx: ToolContext): Promise<void> => {
  const { androidHome, javaHome } = await installAndroidSdk(ctx);
  const env: NodeJS.ProcessEnv = {
    ...ctx.env(),
    ANDROID_HOME: androidHome,
    ANDROID_SDK_ROOT: androidHome,
    JAVA_HOME: javaHome,
  };

  const androidDir = path.join(REPOSITORY_ROOT, "packages/android");
  const fetchStart = Date.now();
  let fetched = false;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const mirror = attempt === 3 ? "false" : "true";
    try {
      // oxlint-disable-next-line no-await-in-loop -- Sequential retry backoff on 429
      await runCommand(
        "timeout",
        [
          "600",
          "./gradlew",
          ":inth-consent-ui:fetchRobolectricRuntime",
          `-Pinth.mavenCentralMirror=${mirror}`,
          "-Dorg.gradle.internal.repository.max.tentatives=6",
          "-Dorg.gradle.internal.repository.initial.backoff=2000",
          "--no-configuration-cache",
          "--console=plain",
        ],
        { cwd: androidDir, env }
      );
      fetched = true;
      break;
    } catch {
      console.error(`Robolectric fetch attempt ${attempt} failed; retrying.`);
      // oxlint-disable-next-line no-await-in-loop -- Clean up daemon before retry
      await runCommand("./gradlew", ["--stop"], { cwd: androidDir, env }).catch(
        () => {
          console.error("Ignoring gradlew --stop failure");
        }
      );
      if (attempt < 3) {
        // oxlint-disable-next-line no-await-in-loop -- Backoff between retries
        await delay(attempt * 60_000);
      }
    }
  }
  if (!fetched) {
    throw new Error("Failed to fetch Robolectric runtime after 3 attempts");
  }
  logPhase("android:robolectric-fetch", fetchStart);

  const gradleStart = Date.now();
  await runCommand(
    "./gradlew",
    [
      ":inth-core:test",
      ":inth-android:testDebugUnitTest",
      ":inth-consent-ui:testDebugUnitTest",
      ":inth-core:publishAllPublicationsToStagingRepository",
      ":inth-android:publishAllPublicationsToStagingRepository",
      ":inth-consent-ui:publishAllPublicationsToStagingRepository",
      "--no-configuration-cache",
      "--console=plain",
    ],
    { cwd: androidDir, env }
  );
  logPhase("android:gradle-test-stage", gradleStart);

  const gradleProps = readFileSync(
    path.join(androidDir, "gradle.properties"),
    "utf-8"
  );
  const versionMatch = /^inth\.native\.version=(?<version>.+)$/mu.exec(
    gradleProps
  );
  const nativeVersion = versionMatch?.groups?.version?.trim();
  if (!nativeVersion) {
    throw new Error(
      "Could not read inth.native.version from packages/android/gradle.properties"
    );
  }

  const consumerDir = mkdtempSync(
    path.join(tmpdir(), "inth-android-consumer-")
  );
  const consumerStart = Date.now();
  try {
    await runCommand(
      "python3",
      [
        "packages/android/consumer-smoke/verify.py",
        "--staging-repository",
        "packages/android/build/maven-staging",
        "--version",
        nativeVersion,
        "--output",
        path.join(consumerDir, "consumer"),
      ],
      { env }
    );
  } finally {
    rmSync(consumerDir, { force: true, recursive: true });
  }
  logPhase("android:consumer-smoke", consumerStart);

  const rnAndroidStart = Date.now();
  await runCommand(
    "./gradlew",
    [
      ":inth-react-native:testDebugUnitTest",
      ":inth-react-native:assembleRelease",
      "--console=plain",
    ],
    {
      cwd: path.join(REPOSITORY_ROOT, "packages/react-native/android"),
      env: {
        ...env,
        INTH_MAVEN_URL: `file://${path.join(androidDir, "build/maven-staging")}`,
      },
    }
  );
  logPhase("android:react-native-gradle", rnAndroidStart);
};

const main = async (): Promise<void> => {
  const [preset, ...args] = process.argv.slice(2);
  const ctx = createToolContext();
  switch (preset) {
    case "cli-native": {
      await runCliNative(ctx);
      return;
    }
    case "sdk-scripts": {
      await runSdkScripts();
      return;
    }
    case "sdk-core-test": {
      await runSdkCoreTest(ctx);
      return;
    }
    case "sdk-tests": {
      await runSdkTestsGroup(ctx, args[0] ?? "");
      return;
    }
    case "sdk-workspace-tests": {
      await runSdkWorkspaceTests(ctx);
      return;
    }
    case "browser": {
      await runBrowser(ctx, args);
      return;
    }
    case "react-native": {
      await runReactNative();
      return;
    }
    case "react-native-compat": {
      await runReactNativeCompat(args[0] ?? "");
      return;
    }
    case "android": {
      await runAndroid(ctx);
      return;
    }
    default: {
      throw new Error(
        `Unknown CI preset "${preset ?? ""}". Expected cli-native, sdk-scripts, sdk-core-test, sdk-tests, sdk-workspace-tests, browser, react-native, react-native-compat, or android.`
      );
    }
  }
};

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main();
}
