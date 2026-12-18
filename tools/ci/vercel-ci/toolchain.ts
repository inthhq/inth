import { spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  chmodSync,
  createReadStream,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export const REPOSITORY_ROOT = path.resolve(import.meta.dirname, "../../..");

export const TOOLS_DIR = process.env.VCI_TOOLS ?? "/opt/vercel-ci";

export const PINNED_TOOLS = {
  androidCmdlineTools: {
    file: "commandlinetools-linux-17093898_latest.zip",
    sha256: "c71a5ad028f8cd0ed744b0876beb0007f93d082a7ba3e215685bb2b6420da9d3",
    url: "https://dl.google.com/android/repository/commandlinetools-linux-17093898_latest.zip",
  },
  cmake: {
    dirName: "cmake-3.31.6-linux-x86_64",
    sha256: "5a1133ff103c71eb5120e2cc3de922733e7d8a26a98ae716397e8676adb367bf",
    url: "https://github.com/Kitware/CMake/releases/download/v3.31.6/cmake-3.31.6-linux-x86_64.tar.gz",
    version: "3.31.6",
  },
  tini: {
    sha256: "c5b0666b4cb676901f90dfcb37106783c5fe2077b04590973b885950611b30ee",
    url: "https://github.com/krallin/tini/releases/download/v0.19.0/tini-static-amd64",
  },
  zig: {
    dirName: "zig-x86_64-linux-0.15.2",
    sha256: "02aa270f183da276e5b5920b1dac44a63f1a49e55050ebde3aecc9eb82f93239",
    url: "https://ziglang.org/download/0.15.2/zig-x86_64-linux-0.15.2.tar.xz",
    version: "0.15.2",
  },
} as const;

export interface RunOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  stdio?: "inherit" | "pipe";
}

export interface ToolContext {
  readonly pathEntries: string[];
  readonly toolsDir: string;
  env: (overrides?: NodeJS.ProcessEnv) => NodeJS.ProcessEnv;
}

export const createToolContext = (): ToolContext => {
  const pathEntries: string[] = [];
  return {
    env: (overrides?: NodeJS.ProcessEnv) => {
      const merged: NodeJS.ProcessEnv = { ...process.env, ...overrides };
      // The browser suites start local servers. Deployment detection sends
      // Nitro output to .vercel and makes SvelteKit install another adapter.
      delete merged.VERCEL;
      delete merged.VERCEL_ENV;
      if (pathEntries.length === 0) {
        return merged;
      }
      const basePath = merged.PATH ?? "";
      return {
        ...merged,
        PATH: basePath
          ? `${pathEntries.join(":")}:${basePath}`
          : pathEntries.join(":"),
      };
    },
    pathEntries,
    toolsDir: TOOLS_DIR,
  };
};

export const logPhase = (phase: string, startedAtMs: number): void => {
  const seconds = ((Date.now() - startedAtMs) / 1000).toFixed(1);
  console.log(`[ci] phase=${phase} duration=${seconds}s`);
};

export const runCommand = async (
  command: string,
  args: readonly string[],
  options: RunOptions = {}
): Promise<void> => {
  const child = spawn(command, [...args], {
    cwd: options.cwd ?? REPOSITORY_ROOT,
    env: options.env ?? process.env,
    stdio: options.stdio ?? "inherit",
  });
  // SAFETY: Node ChildProcess `close` event always yields `[number | null, NodeJS.Signals | null]`
  const [code, signal] = (await once(child, "close")) as [
    number | null,
    NodeJS.Signals | null,
  ];
  if (code === 0) {
    return;
  }
  const detail =
    signal === null
      ? `exited with code ${code ?? 1}`
      : `killed by signal ${signal}`;
  throw new Error(`Command failed (${detail}): ${command} ${args.join(" ")}`);
};

export const runCommandCapture = async (
  command: string,
  args: readonly string[],
  options: Omit<RunOptions, "stdio"> = {}
): Promise<{ status: number; stdout: string; stderr: string }> => {
  const child = spawn(command, [...args], {
    cwd: options.cwd ?? REPOSITORY_ROOT,
    env: options.env ?? process.env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk: Buffer) => {
    stdout += chunk.toString("utf-8");
  });
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf-8");
  });
  // SAFETY: Node ChildProcess `close` event always yields `[number | null, NodeJS.Signals | null]`
  const [code] = (await once(child, "close")) as [
    number | null,
    NodeJS.Signals | null,
  ];
  return { status: code ?? 1, stderr, stdout };
};

export interface NamedPhase {
  readonly name: string;
  readonly run: () => Promise<void>;
}

/**
 * Runs independent setup phases concurrently and logs per-phase timings.
 * Waits for every sibling phase to settle before rethrowing so partial setup
 * work never races teardown, and logs every failure if multiple phases fail.
 */
export const runParallel = async (
  phases: readonly NamedPhase[]
): Promise<void> => {
  const results = await Promise.allSettled(
    phases.map(async (phase) => {
      const startedAt = Date.now();
      try {
        await phase.run();
        logPhase(phase.name, startedAt);
      } catch (error) {
        console.error(`[ci] phase=${phase.name} failed:`, error);
        throw error;
      }
    })
  );
  const failures = results.filter(
    (result): result is PromiseRejectedResult => result.status === "rejected"
  );
  if (failures.length === 1) {
    throw failures[0]?.reason;
  }
  if (failures.length > 1) {
    throw new AggregateError(
      failures.map((failure) => failure.reason),
      `${failures.length} parallel CI setup phases failed`
    );
  }
};

const sha256File = async (filePath: string): Promise<string> => {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
  }
  return hash.digest("hex");
};

export const downloadVerified = async (
  url: string,
  expectedSha256: string,
  destination: string,
  options?: { mode?: number }
): Promise<void> => {
  mkdirSync(path.dirname(destination), { recursive: true });
  const tempPath = `${destination}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await runCommand("curl", [
      "-fsSL",
      "--retry",
      "3",
      "--retry-delay",
      "5",
      "-o",
      tempPath,
      url,
    ]);
    const actual = await sha256File(tempPath);
    if (actual !== expectedSha256) {
      throw new Error(
        `SHA-256 mismatch for ${url}: expected ${expectedSha256}, got ${actual}`
      );
    }
    if (options?.mode !== undefined) {
      chmodSync(tempPath, options.mode);
    }
    renameSync(tempPath, destination);
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw error;
  }
};

export const isUbuntu = (): boolean => {
  const probe = spawnSync("sh", ["-c", "command -v apt-get >/dev/null 2>&1"]);
  return probe.status === 0;
};

export const installOsPackages = async (options: {
  dnf?: readonly string[];
  apt?: readonly string[];
}): Promise<void> => {
  if (isUbuntu()) {
    const apt = options.apt ?? [];
    if (apt.length === 0) {
      return;
    }
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      DEBIAN_FRONTEND: "noninteractive",
    };
    const attempts = 3;
    for (let attempt = 1; ; attempt += 1) {
      try {
        // oxlint-disable-next-line no-await-in-loop -- Sequential retry on transient mirror sync failures
        await runCommand(
          "apt-get",
          ["update", "-qq", "-o", "Acquire::Retries=3"],
          {
            env,
          }
        );
        // oxlint-disable-next-line no-await-in-loop -- Sequential retry on transient mirror sync failures
        await runCommand(
          "apt-get",
          [
            "install",
            "-y",
            "-qq",
            "-o",
            "Acquire::Retries=3",
            "--no-install-recommends",
            ...apt,
          ],
          { env }
        );
        return;
      } catch (error) {
        if (attempt >= attempts) {
          throw error;
        }
        console.warn(
          `[ci] apt-get install failed (attempt ${attempt}/${attempts}); retrying...`
        );
        // oxlint-disable-next-line no-await-in-loop -- Backoff between retries
        await delay(attempt * 3000);
      }
    }
  }
  const dnf = options.dnf ?? [];
  if (dnf.length === 0) {
    return;
  }
  await runCommand("dnf", [
    "install",
    "-y",
    "-q",
    "--setopt=install_weak_deps=False",
    "--setopt=tsflags=nodocs",
    ...dnf,
  ]);
};

export const installZig = async (ctx: ToolContext): Promise<void> => {
  const dir = path.join(ctx.toolsDir, PINNED_TOOLS.zig.dirName);
  if (!existsSync(path.join(dir, "zig"))) {
    const archive = path.join(ctx.toolsDir, "zig.tar.xz");
    await downloadVerified(
      PINNED_TOOLS.zig.url,
      PINNED_TOOLS.zig.sha256,
      archive
    );
    await runCommand("tar", ["-xJf", archive, "-C", ctx.toolsDir]);
    rmSync(archive, { force: true });
  }
  ctx.pathEntries.unshift(dir);
};

export const installCmake = async (ctx: ToolContext): Promise<void> => {
  const dir = path.join(ctx.toolsDir, PINNED_TOOLS.cmake.dirName);
  const binDir = path.join(dir, "bin");
  if (!existsSync(path.join(binDir, "cmake"))) {
    const archive = path.join(ctx.toolsDir, "cmake.tar.gz");
    await downloadVerified(
      PINNED_TOOLS.cmake.url,
      PINNED_TOOLS.cmake.sha256,
      archive
    );
    await runCommand("tar", ["-xzf", archive, "-C", ctx.toolsDir]);
    rmSync(archive, { force: true });
  }
  ctx.pathEntries.unshift(binDir);
};

export const installTini = async (ctx: ToolContext): Promise<string> => {
  const target = path.join(ctx.toolsDir, "tini");
  if (!existsSync(target)) {
    await downloadVerified(
      PINNED_TOOLS.tini.url,
      PINNED_TOOLS.tini.sha256,
      target,
      { mode: 0o755 }
    );
  }
  return target;
};

export const runReaped = async (
  ctx: ToolContext,
  command: string,
  args: readonly string[],
  options: RunOptions = {}
): Promise<void> => {
  const tini = await installTini(ctx);
  await runCommand(tini, ["-s", "-g", "--", command, ...args], options);
};

export const installBrowsers = async (): Promise<void> => {
  await runCommand("bun", ["scripts/ci-browser-deps.ts"]);
};

interface TurboDryTask {
  task?: string;
  cache?: { status?: string };
}

interface TurboDryOutput {
  tasks?: TurboDryTask[];
}

/**
 * Counts non-HIT `test` tasks for the given turbo filters by parsing
 * `turbo run test --dry=json` directly in memory. Falls back to `1` on
 * command or parse failure (logging a diagnostic) so tests still execute safely.
 */
export const turboTestCacheMissCount = async (
  filters: readonly string[],
  env: NodeJS.ProcessEnv = process.env
): Promise<number> => {
  try {
    const result = await runCommandCapture(
      "pnpm",
      ["turbo", "run", "test", "--dry=json", ...filters],
      { env }
    );
    if (result.status !== 0) {
      console.warn(
        `[ci] turbo --dry=json exited ${result.status}; assuming cache miss. stderr: ${result.stderr.trim()}`
      );
      return 1;
    }
    const jsonStart = result.stdout.indexOf("{");
    if (jsonStart === -1) {
      console.warn(
        "[ci] turbo --dry=json produced no JSON payload; assuming cache miss."
      );
      return 1;
    }
    // SAFETY: `turbo run --dry=json` emits a JSON object with `tasks`
    const parsed = JSON.parse(result.stdout.slice(jsonStart)) as TurboDryOutput;
    const tasks = parsed.tasks ?? [];
    return tasks.filter(
      (entry) => entry.task === "test" && entry.cache?.status !== "HIT"
    ).length;
  } catch (error) {
    console.warn(
      "[ci] turbo --dry=json parse failed; assuming cache miss:",
      error
    );
    return 1;
  }
};

export const installAndroidSdk = async (
  ctx: ToolContext
): Promise<{
  androidHome: string;
  javaHome: string;
}> => {
  const javaHome = "/usr/lib/jvm/java-17-openjdk-amd64";
  const androidHome = path.join(ctx.toolsDir, "android-sdk");
  const needTools = !existsSync(
    path.join(androidHome, "cmdline-tools/latest/bin")
  );
  const zipPath = path.join(
    ctx.toolsDir,
    PINNED_TOOLS.androidCmdlineTools.file
  );

  const phases: NamedPhase[] = [
    {
      name: "apt:openjdk",
      run: () =>
        installOsPackages({ apt: ["openjdk-17-jdk-headless", "unzip"] }),
    },
  ];
  if (needTools) {
    phases.push({
      name: "android-cmdline-tools",
      run: () =>
        downloadVerified(
          PINNED_TOOLS.androidCmdlineTools.url,
          PINNED_TOOLS.androidCmdlineTools.sha256,
          zipPath
        ),
    });
  }
  await runParallel(phases);

  if (needTools) {
    await runCommand("unzip", ["-q", zipPath, "-d", ctx.toolsDir]);
    mkdirSync(path.join(androidHome, "cmdline-tools"), { recursive: true });
    await runCommand("mv", [
      path.join(ctx.toolsDir, "cmdline-tools"),
      path.join(androidHome, "cmdline-tools/latest"),
    ]);
    rmSync(zipPath, { force: true });
  }

  // Gradle installs the platform and build-tools only when the license files
  // carry the hashes of the current Android SDK license texts.
  mkdirSync(path.join(androidHome, "licenses"), { recursive: true });
  writeFileSync(
    path.join(androidHome, "licenses/android-sdk-license"),
    "\n8933bad161af4178b1185d1a37fbf41ea5269c55\nd56f5187479451eabf01fb78af6dfcb131a6481e\n24333f8a63b6825ea9c5514f83c2829b004d1fee",
    "utf-8"
  );

  return { androidHome, javaHome };
};
