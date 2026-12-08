// Runs CookieBench configurations in Vercel Sandboxes, one sandbox per
// configuration, all at once, and downloads each result envelope.
//
//   pnpm sandbox                                     c15t and Inth side by side, load only
//   pnpm sandbox --scenario load --scenario accept --iterations 15
//   pnpm sandbox --config benchmarks/nextjs-c15t-vs-inth/run.json
//
// Each sandbox gets this workspace (with the packed SDK in vendor/inth), a
// frozen install, Chromium and its system libraries, then one `cookiebench
// run`. Results land in artifacts/sandbox/<stamp>/, followed by a summary.
// Needs a logged-in Vercel CLI with access to --scope and --project.
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs, promisify } from "node:util";

const { values } = parseArgs({
  options: {
    config: { multiple: true, type: "string" },
    iterations: { default: "15", type: "string" },
    keep: { default: false, type: "boolean" },
    "latency-ms": { default: "0", type: "string" },
    project: { default: "cookiebench", type: "string" },
    scenario: { default: ["load"], multiple: true, type: "string" },
    scope: { default: "inth", type: "string" },
    timeout: { default: "45m", type: "string" },
    vcpus: { default: "4", type: "string" },
    warmups: { default: "3", type: "string" },
  },
});
const configs = values.config ?? [
  "benchmarks/with-c15t-nextjs/run.json",
  "benchmarks/with-inth-nextjs/run.json",
];
const workspace = path.resolve(import.meta.dirname, "..");
for (const config of configs) {
  if (!existsSync(path.join(workspace, config))) {
    throw new Error(`No configuration at ${config}.`);
  }
}
if (!existsSync(path.join(workspace, "vendor/inth/inth-nextjs.tgz"))) {
  throw new Error("No packed SDK in vendor/inth. Run `pnpm pack:inth` first.");
}
const stamp = new Date().toISOString().replaceAll(/[:.]/gu, "-").slice(0, 19);
const out = path.join(workspace, "artifacts/sandbox", stamp);
mkdirSync(out, { recursive: true });
const scope = ["--scope", values.scope, "--project", values.project];

/** Runs a command, prefixing each output line with `label`. */
async function run(label: string, command: string, args: string[]) {
  const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
  const prefix = (chunk: Buffer) =>
    chunk
      .toString()
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => `[${label}] ${line}\n`)
      .join("");
  child.stdout.on("data", (chunk: Buffer) =>
    process.stdout.write(prefix(chunk))
  );
  child.stderr.on("data", (chunk: Buffer) =>
    process.stderr.write(prefix(chunk))
  );
  const [code] = (await once(child, "close")) as [number | null];
  return code ?? 1;
}

/** Runs a command and returns its output; a failed poll reads as running. */
async function capture(command: string, args: string[]) {
  try {
    const { stdout } = await promisify(execFile)(command, args);
    return stdout;
  } catch {
    return "running";
  }
}

async function must(label: string, command: string, args: string[]) {
  const code = await run(label, command, args);
  if (code !== 0) {
    throw new Error(
      `${label}: ${command} ${args[0]} ${args[1]} exited ${code}`
    );
  }
}

const bundle = path.join(os.tmpdir(), `cookiebench-${stamp}.tgz`);
await must("bundle", "tar", [
  "czf",
  bundle,
  "--exclude=node_modules",
  "--exclude=.next",
  "--exclude=artifacts",
  "--exclude=.turbo",
  "--exclude=*.tsbuildinfo",
  "-C",
  workspace,
  ".",
]);

async function runInSandbox(config: string, scenario: string) {
  const variant = path.basename(config, ".json").replace(/^run-?/u, "");
  const arm = [path.basename(path.dirname(config)), variant, scenario]
    .filter(Boolean)
    .join("-");
  const name = `cb-${arm}-${stamp}`.toLowerCase().slice(0, 60);
  const remoteOutput = `artifacts/${arm}.json`;
  // The run goes in the background inside the sandbox and records its exit
  // code in a file, so a dropped CLI stream cannot lose a long measurement.
  const exitFile = `/vercel/cb/artifacts/${arm}.exit`;
  const script = [
    "set -euo pipefail",
    "mkdir -p cb && tar xzf /tmp/bundle.tgz -C cb && cd cb",
    "CI=true pnpm install --frozen-lockfile",
    'sudo env PATH="$PATH" pnpm exec playwright install-deps chromium > /tmp/playwright-deps.log 2>&1',
    "pnpm exec playwright install chromium",
    "mkdir -p artifacts",
    "nproc; free -m | head -2",
    [
      "nohup bash -c '",
      `MOCK_BACKEND_LATENCY_MS=${values["latency-ms"]}`,
      "pnpm -s cookiebench run",
      `--config ${config}`,
      `--scenario ${scenario}`,
      `--iterations ${values.iterations}`,
      `--warmups ${values.warmups}`,
      `--output ${remoteOutput}`,
      `> artifacts/${arm}.out 2>&1;`,
      `echo $? > ${exitFile}' > /dev/null 2>&1 &`,
    ].join(" "),
  ].join("\n");
  const poll = `cat ${exitFile} 2>/dev/null || echo running`;
  await must(arm, "vercel", [
    "sandbox",
    "create",
    ...scope,
    "--name",
    name,
    "--timeout",
    values.timeout,
    "--vcpus",
    values.vcpus,
  ]);
  try {
    await must(arm, "vercel", [
      "sandbox",
      "copy",
      ...scope,
      bundle,
      `${name}:/tmp/bundle.tgz`,
    ]);
    await must(arm, "vercel", [
      "sandbox",
      "exec",
      ...scope,
      name,
      "bash",
      "-lc",
      script,
    ]);
    process.stdout.write(`[${arm}] measuring\n`);
    let code = Number.NaN;
    while (Number.isNaN(code)) {
      // oxlint-disable-next-line no-await-in-loop -- Polls one remote file.
      await sleep(30_000);
      // oxlint-disable-next-line no-await-in-loop -- Polls one remote file.
      const status = await capture("vercel", [
        "sandbox",
        "exec",
        ...scope,
        name,
        "bash",
        "-lc",
        poll,
      ]);
      const last = status.trim().split("\n").at(-1) ?? "";
      code = last === "running" ? Number.NaN : Number(last);
    }
    process.stdout.write(`[${arm}] cookiebench exited ${code}\n`);
    for (const file of [`${arm}.json`, `${arm}.out`]) {
      // oxlint-disable-next-line no-await-in-loop -- Two small downloads.
      await run(arm, "vercel", [
        "sandbox",
        "copy",
        ...scope,
        `${name}:/vercel/cb/artifacts/${file}`,
        path.join(out, file),
      ]);
    }
    // 2 means a failed or incomplete measurement; the envelope still exists.
    // Any other nonzero code, such as a build error, writes no envelope.
    if (code !== 0 && code !== 2) {
      throw new Error(
        `${arm}: the run failed; see ${path.join(out, `${arm}.out`)}`
      );
    }
    return path.join(out, `${arm}.json`);
  } finally {
    if (!values.keep) {
      await run(arm, "vercel", ["sandbox", "remove", ...scope, name]);
    }
  }
}

const settled = await Promise.allSettled(
  configs.flatMap((config) =>
    values.scenario.map((scenario) => runInSandbox(config, scenario))
  )
);
const envelopes = settled.flatMap((result) =>
  result.status === "fulfilled" ? [result.value] : []
);
for (const result of settled) {
  if (result.status === "rejected") {
    process.stderr.write(`${String(result.reason)}\n`);
  }
}
writeFileSync(
  path.join(out, "run.json"),
  `${JSON.stringify({ configs, envelopes, options: values }, null, 2)}\n`
);
if (envelopes.length) {
  await run("summary", "node", [
    path.join(import.meta.dirname, "summarize.ts"),
    ...envelopes,
  ]);
}
process.exitCode = settled.every((result) => result.status === "fulfilled")
  ? 0
  : 1;
