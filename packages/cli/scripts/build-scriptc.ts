import { execFile, spawnSync } from "node:child_process";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { buildSentry } from "./build-sentry.ts";
import { nativeTarget } from "./native-target.ts";
import { signNative, signingIdentity } from "./sign-native.ts";

const target = nativeTarget(
  process.platform,
  process.arch,
  process.env.SCRIPTC_TARGET,
  process.env.SCRIPTC_CC
);
const root = fileURLToPath(new URL("../", import.meta.url));
const output = path.join(
  root,
  "build",
  process.env.SCRIPTC_TARGET
    ? `native-${target.platform}-${target.arch}`
    : "native"
);
const binaries = path.join(root, "dist");
const fixtures = process.argv.includes("--tests");
const production = process.argv.includes("--production");
const identity = signingIdentity(process.env.INTH_CODESIGN_IDENTITY);
if (
  process.argv
    .slice(2)
    .some((argument) => !["--tests", "--production"].includes(argument))
) {
  throw new Error("Usage: build-scriptc.ts [--tests] [--production]");
}
const require = createRequire(import.meta.url);
const execFileAsync = promisify(execFile);
const run = (command: string, args: string[]): string => {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: "utf-8",
    timeout: 600_000,
  });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || `${command} failed.`);
  }
  return result.stdout.trim();
};
await mkdir(output, { recursive: true });
await mkdir(binaries, { recursive: true });
run(process.execPath, [
  path.join(path.dirname(require.resolve("tsrs/package.json")), "bin/tsrs"),
  "-p",
  "tsconfig.native.json",
]);
const commit = spawnSync("git", ["rev-parse", "HEAD"], {
  cwd: root,
  encoding: "utf-8",
});
const revision = /^[0-9a-f]{40}$/u.test(commit.stdout?.trim() ?? "")
  ? commit.stdout.trim()
  : "unknown";
const dirty = spawnSync("git", ["status", "--porcelain", "--", "."], {
  cwd: root,
  encoding: "utf-8",
});
const buildRevision = revision + (dirty.stdout?.trim() ? ".dirty" : "");
const libraries = await buildSentry(root, target, output);
target.sources.push("native-mcp", "native-build");
for (const source of target.sources) {
  const object = path.join(output, `${source}.o`);
  run(target.compiler, [
    ...target.compilerArgs,
    `-DINTH_PRODUCTION=${production ? 1 : 0}`,
    `-DINTH_BUILD_REVISION="${buildRevision}"`,
    "-Wall",
    "-Wextra",
    "-Werror",
    "-c",
    `src/native/${source}.c`,
    "-o",
    object,
  ]);
  libraries.push(object);
}
const tomlObject = path.join(output, "toml.o");
run(target.compiler, [
  ...target.compilerArgs,
  "-c",
  "vendor/tomlc99/toml.c",
  "-o",
  tomlObject,
]);
libraries.push(tomlObject);
if (target.platform === "darwin") {
  const sdk = run("xcrun", ["--show-sdk-path"]);
  for (const framework of ["Security", "CoreFoundation"]) {
    libraries.push(
      path.join(
        sdk,
        `System/Library/Frameworks/${framework}.framework/${framework}.tbd`
      )
    );
  }
}
const manifest = path.join(output, "ffi.json");
await writeFile(
  manifest,
  JSON.stringify(
    {
      ffi_format: 3,
      functions: [
        {
          name: "fileIdentity",
          params: [
            "string",
            "i32",
            "i32",
            {
              callback: {
                id: "identity",
                lifetime: "call",
                params: ["string", { context: "identity" }],
                returns: "void",
              },
            },
            { context: "identity" },
          ],
          returns: "i32",
          symbol: "inth_file_identity",
        },
        {
          name: "productionBuild",
          params: [],
          returns: "i32",
          symbol: "inth_production_build",
        },
        {
          name: "sentryCapture",
          params: [
            "string",
            "string",
            "string",
            "string",
            "string",
            "string",
            "string",
            {
              callback: {
                id: "envelope",
                lifetime: "call",
                params: ["string", { context: "envelope" }],
                returns: "void",
              },
            },
            { context: "envelope" },
          ],
          returns: "i32",
          symbol: "inth_sentry_capture",
        },
        {
          name: "mcpTomlStatus",
          params: ["string"],
          returns: "i32",
          symbol: "inth_mcp_toml_status",
        },
        {
          name: "outputColumns",
          params: [],
          returns: "i32",
          symbol: "inth_output_columns",
        },
        {
          name: "terminalBegin",
          params: [],
          returns: "i32",
          symbol: "inth_terminal_begin",
        },
        {
          name: "terminalEnd",
          params: [],
          returns: "i32",
          symbol: "inth_terminal_end",
        },
        {
          name: "terminalKey",
          params: [],
          returns: "i32",
          symbol: "inth_terminal_key",
        },
        {
          name: "terminalRows",
          params: [],
          returns: "i32",
          symbol: "inth_terminal_rows",
        },
        {
          name: "terminalLine",
          params: ["string"],
          returns: "i32",
          symbol: "inth_terminal_line",
        },
        {
          name: "writeConfig",
          params: ["string", "string"],
          returns: "i32",
          symbol: "inth_write_config",
        },
        {
          name: "writeMcpConfig",
          params: ["string", "string"],
          returns: "i32",
          symbol: "inth_write_mcp_config",
        },
        {
          name: "prepareDirectory",
          params: ["string"],
          returns: "i32",
          symbol: "inth_prepare_directory",
        },
        {
          name: "openBrowser",
          params: ["string"],
          returns: "i32",
          symbol: "inth_open_browser",
        },
        {
          name: "browserUrlValid",
          params: ["string"],
          returns: "i32",
          symbol: "inth_browser_url_valid",
        },
        {
          name: "secretRead",
          params: [
            "string",
            "string",
            {
              callback: {
                id: "value",
                lifetime: "call",
                params: ["string", { context: "value" }],
                returns: "void",
              },
            },
            { context: "value" },
          ],
          returns: "i32",
          symbol: "inth_secret_read",
        },
        {
          name: "secretWrite",
          params: ["string", "string", "string"],
          returns: "i32",
          symbol: "inth_secret_write",
        },
        {
          name: "secretDelete",
          params: ["string", "string"],
          returns: "i32",
          symbol: "inth_secret_delete",
        },
        {
          name: "lockAcquire",
          params: ["string"],
          returns: "i32",
          symbol: "inth_lock_acquire",
        },
        {
          name: "lockRelease",
          params: ["i32"],
          returns: "i32",
          symbol: "inth_lock_release",
        },
        {
          name: "removeDirectory",
          params: ["string"],
          returns: "i32",
          symbol: "inth_remove_directory",
        },
        {
          name: "httpDate",
          params: ["string"],
          returns: "f64",
          symbol: "inth_http_date",
        },
      ],
      libraries,
      system_libraries: target.systemLibraries,
    },
    null,
    2
  )
);
// Positive telemetry fixtures use a separate production object. The CLI keeps
// the requested build mode, and development regressions always use a dev object.
const fixtureManifests = new Map<boolean, string>();
if (fixtures) {
  const contents = await readFile(manifest, "utf-8");
  const writes: Promise<void>[] = [];
  for (const enabled of [false, true]) {
    const object = path.join(
      output,
      `native-build-${enabled ? "production" : "development"}.o`
    );
    run(target.compiler, [
      ...target.compilerArgs,
      `-DINTH_PRODUCTION=${enabled ? 1 : 0}`,
      `-DINTH_BUILD_REVISION="${buildRevision}"`,
      "-c",
      "src/native/native-build.c",
      "-o",
      object,
    ]);
    const filename = path.join(
      output,
      `ffi-${enabled ? "production" : "development"}.json`
    );
    // Replace only the build object in the manifest just written above.
    writes.push(
      writeFile(
        filename,
        contents.replace(
          JSON.stringify(path.join(output, "native-build.o")),
          JSON.stringify(object)
        )
      )
    );
    fixtureManifests.set(enabled, filename);
  }
  await Promise.all(writes);
}
const entries = [{ name: "inth", source: "src/inth.ts" }];
if (fixtures) {
  entries.push({ name: "auth-bench", source: "bench/native-auth.ts" });
  for (const name of [
    "mcp-test",
    "keychain-test",
    "auth-test",
    "agent-test",
    "agent-e2e",
    "transport-test",
    "upload-test",
    "write-test",
    "exit-test",
    "telemetry-test",
    "sentry-test",
    "development-telemetry-test",
    "cli-test",
    "ui-test",
    "output-test",
    "identity-test",
    "file-identity-test",
    "profile-test",
    "organization-test",
    "resource-test",
    "resource-output-test",
    "c15t-test",
  ]) {
    entries.push({ name, source: `test/native/${name}.ts` });
  }
}
const buildEntry = async (entry: (typeof entries)[number]): Promise<void> => {
  let entryManifest = manifest;
  if (
    ["sentry-test", "telemetry-test", "transport-test"].includes(entry.name)
  ) {
    entryManifest = fixtureManifests.get(true) ?? manifest;
  }
  if (entry.name === "development-telemetry-test") {
    entryManifest = fixtureManifests.get(false) ?? manifest;
  }
  try {
    await execFileAsync(
      process.execPath,
      [
        path.join(root, "scripts", "scriptc.ts"),
        "build",
        entry.source,
        "--ffi",
        entryManifest,
        "-o",
        path.join(
          entry.name === "inth" ? binaries : output,
          entry.name + (target.platform === "win32" ? ".exe" : "")
        ),
      ],
      { cwd: root, maxBuffer: 64 * 1024 * 1024, timeout: 600_000 }
    );
  } catch (error) {
    const message =
      error instanceof Error && "stderr" in error && "stdout" in error
        ? `${String(error.stderr)}${String(error.stdout)}`
        : "";
    throw new Error(message || `Scriptc could not build ${entry.name}.`, {
      cause: error,
    });
  }
  console.log(`Built static Scriptc ${entry.name}.`);
};
// SCRIPTC_BUILD_JOBS builds the test fixtures that many at a time (default 1).
// Each build is single-threaded. `inth` builds first, alone, so the compiler's
// shared caches are warm before parallel builds read them.
const jobs = Math.max(
  1,
  Math.trunc(Number(process.env.SCRIPTC_BUILD_JOBS ?? "1")) || 1
);
const [first, ...rest] = entries;
if (first) {
  await buildEntry(first);
}
const queue = [...rest];
await Promise.all(
  Array.from({ length: Math.min(jobs, queue.length) }, async () => {
    for (let entry = queue.shift(); entry; entry = queue.shift()) {
      // oxlint-disable-next-line no-await-in-loop -- Each worker builds one fixture at a time.
      await buildEntry(entry);
    }
  })
);
// Sign before copying compatibility paths so every entry has the same code identity.
if (fixtures) {
  run(target.compiler, [
    ...target.compilerArgs,
    "-Wall",
    "-Wextra",
    "-Werror",
    "test/native/file-identity-precision-test.c",
    "-o",
    path.join(
      output,
      `file-identity-precision-test${target.platform === "win32" ? ".exe" : ""}`
    ),
  ]);
}
if (fixtures && target.platform === "win32") {
  for (const name of ["windows-console-test", "windows-credentials-test"]) {
    run(target.compiler, [
      ...target.compilerArgs,
      "-Wall",
      "-Wextra",
      "-Werror",
      `test/native/${name}.c`,
      path.join(output, "native-url.o"),
      ...target.systemLibraries.map((library) => `-l${library}`),
      "-o",
      path.join(output, `${name}.exe`),
    ]);
  }
}
if (target.platform === "darwin") {
  signNative(path.join(binaries, "inth"), identity);
}
// Preserve paths used during the native experiment, with the same credentials.
const legacy = path.join(root, "dist-bin", "scriptc");
await mkdir(legacy, { recursive: true });
await cp(
  path.join(binaries, target.executable),
  path.join(legacy, target.executable)
);
await cp(
  path.join(binaries, target.executable),
  path.join(legacy, target.platform === "win32" ? "inth-auth.exe" : "inth-auth")
);
await writeFile(
  path.join(binaries, "target.json"),
  JSON.stringify({
    arch: target.arch,
    environment: production ? "production" : "development",
    executable: target.executable,
    platform: target.platform,
  })
);
