import { existsSync } from "node:fs";
// eslint-disable-next-line unicorn/import-style -- Scriptc requires named node:path imports.
import { join } from "node:path";

import { runFrontendCommand } from "../../vendor/inth-setup/frontend/index.ts";
import type { FrontendCommandContext } from "../../vendor/inth-setup/frontend/index.ts";
import {
  applyGeneration,
  installGenerationDependencies,
  parseGenerationWorkflowArguments,
  planGeneration,
  recoverGeneration,
} from "../../vendor/inth-setup/frontend/runtime/index.ts";
import type {
  ApplicationPlan,
  GenerationRuntimeOptions,
  GenerationWorkflowResult,
  PackageManager,
} from "../../vendor/inth-setup/frontend/runtime/index.ts";
import { requireNativeInstaller } from "../../vendor/inth-setup/frontend/runtime/install.ts";
import type { GenerationPlan } from "../../vendor/inth-setup/generate/index.ts";
import {
  legacySnippetInstructions,
  legacySnippets,
  mergeFile,
} from "../../vendor/inth-setup/generate/merge.ts";
import { dependencyName } from "../../vendor/inth-setup/generate/release.ts";
import { adaptAstroGeneration } from "./c15t-astro.ts";
import { runHtmlGenerationWorkflow } from "./c15t-html.ts";
import { adaptNextGeneration, addNextConfigInstructions } from "./c15t-next.ts";
import { adaptNuxtGeneration } from "./c15t-nuxt.ts";
import { adaptReactGeneration } from "./c15t-react.ts";
import { adaptSvelteKitGeneration } from "./c15t-svelte.ts";

/** Public plans contain file metadata, never application file contents. */
export const publicGenerationPlan = (plan: ApplicationPlan) => ({
  dependencies: plan.dependencies,
  files: plan.files.map((file) => ({ exists: file.exists, path: file.path })),
  instructions: plan.instructions,
  root: plan.root,
});

// Upstream 3.0.0 prints every insert when an existing file needs any insert.
const missingInsertInstructions = (
  plan: ApplicationPlan,
  generation: GenerationPlan
): void => {
  for (const file of plan.files) {
    const merge = generation.merge?.[file.path];
    if (!file.exists || merge?.type !== "insert") {
      continue;
    }
    let current = file.content;
    const snippets: string[] = [];
    for (const insert of merge.inserts) {
      const merged = mergeFile(current, "", {
        inserts: [insert],
        marker: merge.marker,
        type: "insert",
      });
      if (merged !== current) {
        snippets.push(
          insert.before
            ? `${insert.content}\n(before ${insert.before})`
            : insert.content
        );
      }
      current = merged;
    }
    const prefix = `Add to ${file.path}:\n`;
    plan.instructions = [
      ...plan.instructions.map((instruction) =>
        instruction.startsWith(prefix)
          ? `${prefix}${snippets.join("\n")}`
          : instruction
      ),
      ...legacySnippetInstructions(
        file.path,
        legacySnippets(file.content, merge)
      ),
    ];
  }
};

const environmentKey = (line: string): string =>
  line
    .trim()
    .replace(/^export\s+/u, "")
    .split("=")[0]
    ?.trim() ?? "";

// Describe edits to public generated assignments without exposing current values.
const environmentInstructions = (
  plan: ApplicationPlan,
  generation: GenerationPlan
): void => {
  for (const file of plan.files) {
    const merge = generation.merge?.[file.path];
    const generated = generation.files[file.path];
    if (!file.exists || merge?.type !== "env" || !generated) {
      continue;
    }
    const prefix = `Add to ${file.path}:\n`;
    plan.instructions = plan.instructions.filter(
      (instruction) => !instruction.startsWith(prefix)
    );
    for (const line of generated.split("\n").filter(Boolean)) {
      const key = environmentKey(line);
      const count = file.content
        .split("\n")
        .filter((current) => environmentKey(current) === key).length;
      if (
        count <= 1 &&
        mergeFile(file.content, `${line}\n`, merge) === file.content
      ) {
        continue;
      }
      let action = `Add to ${file.path}:`;
      if (count > 1) {
        action = `Replace all ${key} assignments in ${file.path} with this single assignment:`;
      } else if (count === 1) {
        action = `Replace the ${key} assignment in ${file.path} with:`;
      }
      plan.instructions.push(`${action}\n${line}`);
    }
  }
};

const installAppliedPlan = async (
  plan: ApplicationPlan,
  created: string[],
  manager: PackageManager,
  signal?: AbortSignal
): Promise<void> => {
  try {
    await installGenerationDependencies(
      plan.root,
      plan.dependencies,
      manager,
      signal
    );
  } catch (error) {
    if (!created.length || !(error instanceof Error)) {
      throw error;
    }
    throw new Error(`${error.message} Created: ${created.join(", ")}.`, {
      cause: error,
    });
  }
};

export interface SetupGenerationOptions extends GenerationRuntimeOptions {
  /**
   * npm specifier for the `@inth` packages, such as `latest`. Defaults to
   * the generator's release line.
   */
  inthRelease?: string;
  /** Skip generated `.env` files when the caller owns private env writing. */
  omitEnvFiles?: boolean;
}

/** Install the `@inth` packages from `release` instead of the generator's line. */
const pinInthPackages = (generation: GenerationPlan, release: string): void => {
  const pinned = generation.dependencies.map((dependency) => {
    const name = dependencyName(dependency);
    return name.startsWith("@inth/") ? `${name}@${release}` : dependency;
  });
  const listed = `Install dependencies: ${generation.dependencies.join(" ")}.`;
  generation.instructions = generation.instructions.map((instruction) =>
    instruction === listed
      ? `Install dependencies: ${pinned.join(" ")}.`
      : instruction
  );
  generation.dependencies = pinned;
};

const stripGeneratedEnvFiles = (
  data: GenerationPlan,
  omitEnvFiles: boolean | undefined
): void => {
  if (!omitEnvFiles) {
    return;
  }
  delete data.files[".env"];
  if (data.merge) {
    delete data.merge[".env"];
  }
};

/** Adapt upstream plans before using its filesystem and installation runtime. */
export const runGenerationWorkflow = async (
  args: string[],
  context: FrontendCommandContext,
  options: SetupGenerationOptions
): Promise<GenerationWorkflowResult> => {
  if (
    !existsSync(join(options.cwd, "package.json")) &&
    (args.includes("html") || context.generation?.framework === "html")
  ) {
    return runHtmlGenerationWorkflow(args, context, options);
  }
  options.signal?.throwIfAborted();
  const flags = parseGenerationWorkflowArguments(args);
  const generation = runFrontendCommand(flags.forwarded, context);
  if (generation.command !== "setup" && generation.command !== "generate") {
    throw new Error("The generation runtime accepts setup and generate only.");
  }
  const shouldInstall =
    flags.apply &&
    !flags.skipInstall &&
    generation.data.dependencies.length > 0;
  if (shouldInstall && !options.packageManager) {
    throw new Error(
      "Supply a package manager from the host or use --skip-install."
    );
  }
  if (shouldInstall) {
    requireNativeInstaller();
  }
  if (options.inthRelease) {
    pinInthPackages(generation.data, options.inthRelease);
  }
  const recovered = flags.resume ? recoverGeneration(options.cwd) : false;
  adaptAstroGeneration(generation.data, options.cwd);
  adaptNextGeneration(generation.data, options.cwd);
  adaptNuxtGeneration(generation.data, options.cwd);
  adaptReactGeneration(generation.data, options.cwd);
  adaptSvelteKitGeneration(generation.data, options.cwd);
  stripGeneratedEnvFiles(generation.data, options.omitEnvFiles);
  const plan = planGeneration(options.cwd, generation.data);
  addNextConfigInstructions(plan, generation.data);
  missingInsertInstructions(plan, generation.data);
  environmentInstructions(plan, generation.data);
  options.signal?.throwIfAborted();
  const created = flags.apply ? applyGeneration(plan) : [];
  let installed = false;
  if (shouldInstall && options.packageManager) {
    await installAppliedPlan(
      plan,
      created,
      options.packageManager,
      options.signal
    );
    installed = true;
  }
  return {
    applied: flags.apply,
    command: generation.command,
    created,
    installed,
    plan,
    recovered,
  };
};
