import { execFileSync, spawn } from "node:child_process";
import {
  accessSync,
  constants,
  existsSync,
  readFileSync,
  statSync,
} from "node:fs";
// eslint-disable-next-line unicorn/import-style -- Scriptc requires named node:path imports.
import { basename, delimiter, dirname, join } from "node:path";

import { createInthAgentSetupPlan } from "../../vendor/inth-setup/frontend/agent/inth.ts";
import type { InthAgentSandboxInfo } from "../../vendor/inth-setup/frontend/agent/inth.ts";
import {
  requireProjectBackendURL,
  resolveProject,
} from "../../vendor/inth-setup/frontend/projects.ts";
import { recoverGeneration } from "../../vendor/inth-setup/frontend/runtime/index.ts";
import type { GenerationWorkflowResult } from "../../vendor/inth-setup/frontend/runtime/index.ts";
import { boilerplateFrameworks } from "../../vendor/inth-setup/generate/index.ts";
import type { BoilerplateFramework } from "../../vendor/inth-setup/generate/index.ts";
import type { CliArguments } from "../arguments.ts";
import {
  authAudience,
  claimReminderMessage,
  existingSandboxMessage,
} from "../auth-context.ts";
import {
  defaultProjectName,
  dependencyNames,
  detectFramework,
  detectPackageManager,
  CODING_AGENTS,
  hostedProject,
  LOCKFILE_NAMES,
  SETUP_PRODUCTS,
} from "../c15t.ts";
import type {
  ApiProject,
  CodingAgent,
  InitFramework,
  PackageManifest,
  SetupOptions,
  SetupProduct,
} from "../c15t.ts";
import { CliError } from "../cli-error.ts";
import { HttpError } from "../http-error.ts";
import { chooseOrganization, terminalText } from "../organizations.ts";
import type { Organization, OrganizationUI } from "../organizations.ts";
import { printResult } from "../output.ts";
import {
  assertLocalCredentialFilesSafe,
  formatExpirySummary,
  frameworkProjectUrlEnvVar,
  LOCAL_SECRET_ENV_FILE,
  provisionAnonymousProject,
  readClaimBreadcrumb,
  UNCLAIMED_DEFAULT_REGION,
  writeClaimBreadcrumb,
  writePrivateProjectEnv,
} from "../unclaimed-claim.ts";
import { createAgentSetupPlan } from "./c15t-agent.ts";
import {
  publicGenerationPlan,
  runGenerationWorkflow,
} from "./c15t-generation.ts";
import { detectMobileProject } from "./mobile/detect.ts";
import type { MobileProject } from "./mobile/detect.ts";
import type { NativeApi } from "./native-api.ts";
import { invalidResponse } from "./native-protocol.ts";
import type { NativeContext } from "./native-state.ts";
import { nativeUI } from "./native-ui.ts";

interface ProjectPage {
  success: boolean;
  data: ApiProject[];
  pagination: { hasMore: boolean; nextCursor: string | null };
}
interface ProjectDetail {
  success: boolean;
  data: ApiProject;
}
interface ProjectSelection {
  name: string;
  // Absent when the user asked for a new project.
  project?: ApiProject;
}
interface ScaffoldCheck {
  framework: BoilerplateFramework;
  // The files were already reviewed and confirmed for a new project.
  confirmed: boolean;
  // False after a dry run for a new project, which creates nothing.
  proceed: boolean;
}
interface Region {
  id: string;
  label: string;
}
interface RegionList {
  success: boolean;
  data: Region[];
}

const NEW_PROJECT = "__inth_new_project__";
// Where c15t's runtime journals an apply; see vendor/inth-setup/frontend/runtime/files.ts.
const RECOVERY_DIRECTORY = ".c15t-native-generation";
// A new project's consent backend usually provisions within a minute.
const PROVISION_ATTEMPTS = 30;
const PROVISION_INTERVAL_MS = 2000;

const choice = (id: string, name: string): Organization => ({
  id,
  name,
  role: "",
  slug: id,
});

const asBoilerplateFramework = (
  framework: InitFramework | undefined
): BoilerplateFramework | undefined =>
  boilerplateFrameworks.find((target) => target === framework);

const readManifest = (directory: string): PackageManifest | undefined => {
  const file = join(directory, "package.json");
  if (!existsSync(file)) {
    return undefined;
  }
  try {
    // SAFETY: Scriptc validates the declared package.json fields at runtime.
    return JSON.parse(readFileSync(file, "utf-8")) as PackageManifest;
  } catch {
    throw new CliError("invalid_config", "Cannot read package.json.");
  }
};

// Lockfiles in the nearest directory that has one, for monorepo apps.
const nearestLockfiles = (directory: string): string[] => {
  let current = directory;
  for (;;) {
    const found: string[] = [];
    for (const name of LOCKFILE_NAMES) {
      if (existsSync(join(current, name))) {
        found.push(name);
      }
    }
    const parent = dirname(current);
    if (found.length || parent === current) {
      return found;
    }
    current = parent;
  }
};

const pagesRouter = (directory: string): boolean =>
  !existsSync(join(directory, "app")) &&
  !existsSync(join(directory, "src", "app")) &&
  (existsSync(join(directory, "pages")) ||
    existsSync(join(directory, "src", "pages")));

const findExecutableOnPath = (
  directories: string[],
  command: string
): boolean =>
  directories.some((directory) => {
    if (!directory) {
      return false;
    }
    const candidate = join(directory, command);
    try {
      if (!statSync(candidate).isFile()) {
        return false;
      }
      if (process.platform !== "win32") {
        accessSync(candidate, constants.X_OK);
      }
      return true;
    } catch {
      return false;
    }
  });

const resolveInstalledAgent = (
  directories: string[],
  agent: CodingAgent
): CodingAgent | null => {
  if (findExecutableOnPath(directories, agent.command)) {
    return agent;
  }
  for (const fallback of agent.fallbackCommands ?? []) {
    if (findExecutableOnPath(directories, fallback)) {
      return { ...agent, command: fallback };
    }
  }
  return null;
};

// Agents on PATH. Launching is macOS and Linux only, like c15t's own launcher.
const installedAgents = (): CodingAgent[] => {
  if (process.platform === "win32") {
    return [];
  }
  const directories = (process.env.PATH ?? "").split(delimiter);
  const resolved: CodingAgent[] = [];
  for (const agent of CODING_AGENTS) {
    const found = resolveInstalledAgent(directories, agent);
    if (found) {
      resolved.push(found);
    }
  }
  return resolved;
};

const visibleAgentsForPicker = (agents: CodingAgent[]): CodingAgent[] => {
  const installedIds = new Set(agents.map((agent) => agent.id));
  return agents.filter(
    (agent) =>
      !agent.skipWhenInstalled || !installedIds.has(agent.skipWhenInstalled)
  );
};

const clipboardCandidates = (): [string, string[]][] => {
  if (process.platform === "darwin") {
    return [["pbcopy", []]];
  }
  if (process.platform === "win32") {
    return [["clip", []]];
  }
  return [
    ["wl-copy", []],
    ["xclip", ["-selection", "clipboard"]],
    ["xsel", ["--clipboard", "--input"]],
  ];
};

const copyPromptToClipboard = (prompt: string): boolean => {
  for (const [cmd, args] of clipboardCandidates()) {
    try {
      execFileSync(cmd, args, {
        input: prompt,
        stdio: ["pipe", "ignore", "ignore"],
      });
      return true;
    } catch {
      // Try next clipboard utility.
    }
  }
  return false;
};

const launchAgent = async (
  agent: CodingAgent,
  prompt: string,
  cwd: string,
  signal: AbortSignal
): Promise<number> => {
  signal.throwIfAborted();
  // eslint-disable-next-line promise/avoid-new -- Adapt Scriptc child process events to the async command contract.
  return await new Promise<number>((resolve, reject) => {
    const child = spawn(agent.command, [...agent.args, prompt], {
      cwd,
      stdio: "inherit",
    });
    const cancel = (): void => {
      child.kill("SIGTERM");
    };
    signal.addEventListener("abort", cancel);
    child.on("error", () => {
      signal.removeEventListener("abort", cancel);
      reject(
        new CliError(
          "command_failed",
          `Cannot start ${agent.name}. Check that ${agent.command} runs in this terminal.`
        )
      );
    });
    child.on("exit", (code: number | null) => {
      signal.removeEventListener("abort", cancel);
      if (signal.aborted) {
        reject(
          new CliError(
            "cancelled",
            `${agent.name} stopped. Review any changes it made.`
          )
        );
      } else {
        resolve(code ?? 1);
      }
    });
  });
};

const sleep = async (ms: number, signal: AbortSignal): Promise<void> => {
  signal.throwIfAborted();
  // eslint-disable-next-line promise/avoid-new -- Scriptc timers have no promise API.
  await new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
  signal.throwIfAborted();
};

const planText = (result: GenerationWorkflowResult): string => {
  const lines = [`Files in ${result.plan.root}:`];
  for (const file of result.plan.files) {
    lines.push(`  ${file.path}${file.exists ? " (unchanged)" : ""}`);
  }
  lines.push(`Packages: ${result.plan.dependencies.join(" ")}`);
  return lines.join("\n");
};

// Scriptc classes cannot hold an AbortSignal, so the signal stays in closures.
interface SetupTerminal {
  organizations: OrganizationUI;
  ui: (title: string) => OrganizationUI;
  wait: (ms: number) => Promise<void>;
}

class Setup {
  private readonly options: CliArguments;
  private readonly setup: SetupOptions;
  private readonly product: SetupProduct;
  private readonly api: NativeApi;
  private readonly terminal: SetupTerminal;
  private readonly interactive: boolean;
  constructor(
    options: CliArguments,
    setup: SetupOptions,
    product: SetupProduct,
    api: NativeApi,
    terminal: SetupTerminal
  ) {
    this.options = options;
    this.setup = setup;
    this.product = product;
    this.api = api;
    this.terminal = terminal;
    this.interactive = terminal.ui("").interactive;
  }

  select(title: string, choices: Organization[]): Promise<string> {
    return this.terminal.ui(title).select(choices);
  }

  async organization(context: NativeContext): Promise<string> {
    const selected = await context.resolve(this.options.organization);
    if (selected) {
      return selected;
    }
    return chooseOrganization(
      await this.api.organizations(),
      undefined,
      undefined,
      this.terminal.organizations
    );
  }

  async projects(organization: string): Promise<ApiProject[]> {
    const projects: ApiProject[] = [];
    const cursors: string[] = [];
    let cursor = "";
    for (let page = 0; page < 100; page += 1) {
      const query = new URLSearchParams({ limit: "100" });
      if (cursor) {
        query.set("cursor", cursor);
      }
      // eslint-disable-next-line no-await-in-loop -- Each page needs the previous cursor.
      const response = await this.api.execute(
        `/v1/projects?${query.toString()}`,
        "GET",
        undefined,
        organization
      );
      let value: ProjectPage;
      try {
        // SAFETY: Scriptc validates the page record and each project at runtime.
        value = JSON.parse(response.body) as ProjectPage;
      } catch {
        throw invalidResponse(response, "Invalid project list response.");
      }
      for (const project of value.data) {
        projects.push(project);
      }
      const next = value.pagination.nextCursor ?? "";
      if (!value.pagination.hasMore) {
        return projects;
      }
      if (!next || cursors.includes(next)) {
        break;
      }
      cursors.push(next);
      cursor = next;
    }
    throw new CliError(
      "invalid_response",
      "Invalid project pagination cursor."
    );
  }

  async project(id: string): Promise<ApiProject> {
    const response = await this.api.execute(
      `/v1/projects/${encodeURIComponent(id)}`,
      "GET"
    );
    try {
      // SAFETY: Scriptc validates the project record at runtime.
      return (JSON.parse(response.body) as ProjectDetail).data;
    } catch {
      throw invalidResponse(response, "Invalid project response.");
    }
  }

  async region(): Promise<string> {
    if (this.setup.region) {
      return this.setup.region;
    }
    const response = await this.api.execute("/v1/regions", "GET");
    let regions: Region[];
    try {
      // SAFETY: Scriptc validates each region record at runtime.
      regions = (JSON.parse(response.body) as RegionList).data;
    } catch {
      throw invalidResponse(response, "Invalid region response.");
    }
    const [only] = regions;
    if (regions.length === 1 && only) {
      return only.id;
    }
    if (!this.interactive || regions.length === 0) {
      throw new CliError(
        "interaction_required",
        "Choose a region with --region <id>. Run inth region list to see them."
      );
    }
    return this.select(
      "Choose a region for the project",
      regions.map((region) => choice(region.id, region.label))
    );
  }

  async create(organization: string, name: string): Promise<ApiProject> {
    const region = await this.region();
    const consent = this.setup.website
      ? {
          branding: this.product.branding,
          trustedOrigins: [this.setup.website, "localhost"],
        }
      : { branding: this.product.branding };
    const response = await this.api.execute(
      "/v1/projects",
      "POST",
      // The project API nests branding under consent, like inth project create.
      JSON.stringify({
        consent,
        name,
        region,
      }),
      organization
    );
    let created: ApiProject;
    try {
      // SAFETY: Scriptc validates the project record at runtime.
      created = (JSON.parse(response.body) as ProjectDetail).data;
    } catch {
      throw invalidResponse(response, "Invalid project response.");
    }
    console.error(`Created project ${terminalText(created.name)}.`);
    return created;
  }

  // Picks an existing project or names a new one. Creation waits until the
  // local checks pass, so a failed setup leaves no project behind.
  async chooseProject(
    organization: string,
    manifest: PackageManifest | undefined,
    cwd: string
  ): Promise<ProjectSelection> {
    const name =
      this.setup.name ??
      this.setup.website ??
      defaultProjectName(manifest?.name, basename(cwd));
    if (
      this.setup.name ||
      this.setup.website ||
      (this.product.command === "init" &&
        this.setup.region &&
        !this.setup.project)
    ) {
      return { name };
    }
    const projects = await this.projects(organization);
    if (this.setup.project) {
      try {
        const match = resolveProject(
          this.setup.project,
          projects.map((project) => hostedProject(project))
        );
        const project = projects.find((entry) => entry.id === match.id);
        if (project) {
          return { name: project.name, project };
        }
      } catch (error) {
        throw new CliError(
          "usage_error",
          error instanceof Error ? error.message : "Project not found."
        );
      }
    }
    if (!this.interactive) {
      throw new CliError(
        "interaction_required",
        "Choose a project with --project <id|name>, or create one with --name <name>."
      );
    }
    // First, so it stays visible when the picker scrolls through many projects.
    const choices = [
      choice(NEW_PROJECT, `Create a new project named "${name}"`),
    ];
    for (const project of projects) {
      choices.push(choice(project.id, project.name));
    }
    const selected = await this.select("Choose your Inth project", choices);
    const project = projects.find((entry) => entry.id === selected);
    if (project) {
      return { name: project.name, project };
    }
    return { name };
  }

  // Wait for a new project's consent backend, then return its URL.
  async backendURL(start: ApiProject): Promise<string> {
    let project = start;
    for (let attempt = 0; !project.consent?.backendUrl; attempt += 1) {
      if (attempt >= PROVISION_ATTEMPTS) {
        throw new CliError(
          "command_failed",
          `Project ${terminalText(project.name)} is still provisioning. Retry with inth ${this.product.command} --project ${project.id} in a minute.`
        );
      }
      if (attempt === 0) {
        console.error("Waiting for the project's consent backend...");
      }
      // eslint-disable-next-line no-await-in-loop -- Poll until provisioning finishes.
      await this.terminal.wait(PROVISION_INTERVAL_MS);
      // eslint-disable-next-line no-await-in-loop -- Poll until provisioning finishes.
      project = await this.project(project.id);
    }
    return requireProjectBackendURL(hostedProject(project));
  }

  action(agents: CodingAgent[], scaffold: boolean): Promise<string> {
    if (this.setup.action) {
      return Promise.resolve(this.setup.action);
    }
    const isInit = this.product.command === "init";
    if (!this.interactive) {
      // When an AI agent (or Tembo / piped shell) invokes `inth init`, emit the
      // setup prompt directly to stdout instead of demanding interactive input.
      if (isInit) {
        return Promise.resolve("prompt");
      }
      throw new CliError(
        "interaction_required",
        "Choose an agent flag, scaffold, copy, or prompt."
      );
    }
    const visible = visibleAgentsForPicker(agents);
    const [onlyAgent] = visible;
    const choices = visible.length
      ? [
          choice(
            "agent",
            visible.length === 1 && onlyAgent
              ? `Start ${onlyAgent.name} (recommended)`
              : "Start a coding agent (recommended)"
          ),
        ]
      : [];
    choices.push(
      choice(
        "copy",
        visible.length
          ? "Copy setup prompt to clipboard"
          : "Copy setup prompt to clipboard (recommended)"
      ),
      choice("prompt", "Print setup prompt")
    );
    // HTML sites can scaffold without a package manifest (`inth c15t` only).
    if (scaffold && !isInit) {
      choices.push(
        choice("scaffold", "Scaffold the framework quickstart files")
      );
    }
    return this.select(
      `How do you want to set up ${this.product.name}?`,
      choices
    );
  }

  async agent(agents: CodingAgent[]): Promise<CodingAgent> {
    const requested = this.setup.agent;
    if (requested) {
      const spec = CODING_AGENTS.find((entry) => entry.id === requested);
      if (process.platform === "win32") {
        throw new CliError(
          "usage_error",
          `inth cannot start coding agents on Windows yet. Run inth ${this.product.command} copy or prompt and paste it into your agent.`
        );
      }
      const installed = agents.find((entry) => entry.id === requested);
      if (!installed) {
        throw new CliError(
          "usage_error",
          `${spec?.name ?? requested} is not installed: ${spec?.command ?? requested} is not on PATH. Install it, or run inth ${this.product.command} copy and paste the prompt into your agent.`
        );
      }
      return installed;
    }
    const visible = visibleAgentsForPicker(agents);
    const [only] = visible;
    if (visible.length === 1 && only) {
      return only;
    }
    const selected = await this.select(
      "Pick a coding agent",
      visible.map((agent) => choice(agent.id, agent.name))
    );
    const agent = visible.find((entry) => entry.id === selected);
    if (!agent) {
      throw new CliError("cancelled", `${this.product.name} setup cancelled.`);
    }
    return agent;
  }

  async framework(
    detected: BoilerplateFramework | undefined
  ): Promise<BoilerplateFramework> {
    const requested = asBoilerplateFramework(this.setup.framework) ?? detected;
    if (requested) {
      return requested;
    }
    if (!this.interactive) {
      throw new CliError(
        "interaction_required",
        "No supported framework found in package.json. Use --framework <name>."
      );
    }
    const selected = await this.select(
      "Choose your framework",
      boilerplateFrameworks.map((framework) => choice(framework, framework))
    );
    const framework = boilerplateFrameworks.find((entry) => entry === selected);
    if (!framework) {
      throw new CliError("cancelled", `${this.product.name} setup cancelled.`);
    }
    return framework;
  }

  // An interrupted apply blocks every later plan until it is undone.
  async recover(cwd: string): Promise<void> {
    if (!existsSync(join(cwd, RECOVERY_DIRECTORY))) {
      return;
    }
    if (!this.setup.resume) {
      const { command } = this.product;
      const message = `An earlier inth ${command} scaffold in this app was interrupted. Run inth ${command} scaffold --resume to undo its partial files and try again.`;
      if (!this.interactive || this.setup.dryRun) {
        throw new CliError("interaction_required", message);
      }
      const selected = await this.select(
        `An earlier ${this.product.name} setup in this app was interrupted`,
        [
          choice("resume", "Undo its partial files and continue"),
          choice("cancel", "Cancel"),
        ]
      );
      if (selected !== "resume") {
        throw new CliError(
          "cancelled",
          `${this.product.name} setup cancelled.`
        );
      }
    }
    if (recoverGeneration(cwd)) {
      console.error(`Undid the interrupted ${this.product.name} setup.`);
    }
  }

  // Local scaffold checks, plus review and confirmation for a new project.
  async prepareScaffold(
    cwd: string,
    detected: BoilerplateFramework | undefined,
    selection: ProjectSelection,
    install: boolean,
    signal: AbortSignal
  ): Promise<ScaffoldCheck> {
    const framework = await this.framework(detected);
    await this.recover(cwd);
    if (selection.project) {
      return { confirmed: false, framework, proceed: true };
    }
    const confirmed = await this.confirmNewScaffold(
      cwd,
      framework,
      selection.name,
      install && framework !== "html",
      signal
    );
    return { confirmed, framework, proceed: confirmed };
  }

  // A new project's backend URL matches no existing file and does not change
  // the file list, so review a placeholder plan before creating the project.
  // Returns false after a dry run, when nothing should be created.
  async confirmNewScaffold(
    cwd: string,
    framework: BoilerplateFramework,
    name: string,
    install: boolean,
    signal: AbortSignal
  ): Promise<boolean> {
    const draft = await runGenerationWorkflow(
      ["setup", "--framework", framework],
      { generation: { backendURL: "https://new-project.invalid" } },
      { cwd, inthRelease: this.product.inthRelease, signal }
    );
    // Omit contents, which hold the placeholder URL.
    const files = draft.plan.files.map((file) => ({
      exists: file.exists,
      path: file.path,
    }));
    if (this.setup.dryRun) {
      printResult(
        this.options.json,
        `${planText(draft)}\nRun without --dry-run to create the project "${terminalText(name)}" and write these files.`,
        JSON.stringify({
          action: "scaffold",
          framework,
          plan: {
            dependencies: draft.plan.dependencies,
            files,
            root: draft.plan.root,
          },
          project: { backendUrl: null, id: null, name },
        })
      );
      return false;
    }
    if (!this.options.json) {
      console.error(planText(draft));
    }
    await this.confirm(files.filter((file) => !file.exists).length, install);
    return true;
  }

  async confirm(count: number, install: boolean): Promise<void> {
    if (this.setup.yes) {
      return;
    }
    if (!this.interactive) {
      throw new CliError(
        "interaction_required",
        "Use --yes to write files without confirming, or --dry-run to preview them."
      );
    }
    const packages = install ? " and install packages" : "";
    const selected = await this.select("Write these files?", [
      choice("write", `Create ${count} files${packages}`),
      choice("cancel", "Cancel"),
    ]);
    if (selected !== "write") {
      throw new CliError("cancelled", `${this.product.name} setup cancelled.`);
    }
  }
}

const requireManifest = (
  manifest: PackageManifest | undefined,
  product: SetupProduct
): PackageManifest => {
  if (!manifest) {
    throw new CliError(
      "usage_error",
      `Run inth ${product.command} scaffold from the app directory that contains package.json.`
    );
  }
  return manifest;
};

const detectMobileFramework = (
  mobile: MobileProject | undefined
): InitFramework | undefined => {
  if (!mobile) {
    return undefined;
  }
  if (
    mobile.kind === "expo" ||
    mobile.kind === "react-native" ||
    mobile.kind === "nitro-ui"
  ) {
    return mobile.kind;
  }
  if (mobile.platforms.includes("ios")) {
    return "swift";
  }
  if (mobile.platforms.includes("android")) {
    return "android";
  }
  return undefined;
};

const scaffoldFramework = (
  manifest: PackageManifest | undefined,
  cwd: string
): BoilerplateFramework | undefined => {
  if (manifest) {
    return detectFramework(dependencyNames(manifest), pagesRouter(cwd));
  }
  return existsSync(join(cwd, "index.html")) ? "html" : undefined;
};

// A module inside a larger workspace owns its own service. Stop at the
// nearest app boundary so a Go parent cannot claim a nested web app.
const isGoModule = (cwd: string, mobileRoot: string | undefined): boolean => {
  let directory = cwd;
  for (;;) {
    const hasManifest = existsSync(join(directory, "package.json"));
    const html = existsSync(join(directory, "index.html"));
    if (existsSync(join(directory, "go.mod"))) {
      if (hasManifest || html || mobileRoot === directory) {
        throw new CliError(
          "usage_error",
          "Found Go and another app in this directory. Use --framework go or select the other framework."
        );
      }
      return true;
    }
    if (existsSync(join(directory, "go.work"))) {
      throw new CliError(
        "usage_error",
        "Run inth init in the target Go module or select a target with --framework."
      );
    }
    const parent = dirname(directory);
    if (
      hasManifest ||
      html ||
      directory === mobileRoot ||
      parent === directory ||
      existsSync(join(directory, ".git"))
    ) {
      return false;
    }
    directory = parent;
  }
};

const detectInitFramework = (
  manifest: PackageManifest | undefined,
  cwd: string
): InitFramework | undefined => {
  const project = detectMobileProject(cwd);
  if (isGoModule(cwd, project?.root)) {
    return "go";
  }
  const mobile = detectMobileFramework(project);
  if (mobile) {
    return mobile;
  }
  const dependencies = manifest ? dependencyNames(manifest) : [];
  if (
    dependencies.includes("@angular/core") &&
    !dependencies.includes("astro")
  ) {
    return "angular";
  }
  return scaffoldFramework(manifest, cwd);
};

const canScaffold = (
  manifest: PackageManifest | undefined,
  framework: BoilerplateFramework | undefined
): boolean => Boolean(manifest) || framework === "html";

const requireScaffoldApp = (
  manifest: PackageManifest | undefined,
  framework: BoilerplateFramework | undefined,
  product: SetupProduct
): void => {
  if (framework !== "html") {
    requireManifest(manifest, product);
  }
};

const shouldInstall = (skip: boolean, dependencies: string[]): boolean =>
  !skip && dependencies.length > 0;

const resultText = (
  result: GenerationWorkflowResult,
  manager: string,
  product: SetupProduct
): string => {
  const lines = [
    result.created.length
      ? `Created ${result.created.length} files.`
      : `The ${product.name} files are already in place.`,
  ];
  if (result.installed) {
    lines.push(`Installed ${product.name} packages with ${manager}.`);
  } else if (result.plan.dependencies.length) {
    lines.push(`Install the packages: ${result.plan.dependencies.join(" ")}`);
  }
  lines.push("", "Next steps:");
  for (const instruction of result.plan.instructions) {
    lines.push(`- ${instruction}`);
  }
  return lines.join("\n");
};

const startAgent = async (
  agent: CodingAgent,
  prompt: string,
  cwd: string,
  project: string,
  product: SetupProduct,
  signal: AbortSignal
): Promise<void> => {
  console.error(
    `Starting ${agent.name} in ${cwd} to set up ${product.name} for ${terminalText(project)}.`
  );
  const status = await launchAgent(agent, prompt, cwd, signal);
  if (status !== 0) {
    throw new CliError(
      "command_failed",
      `${agent.name} exited with status ${status}. Review any changes it made.`
    );
  }
  const resume = agent.resume
    ? ` Continue the conversation with ${agent.resume}.`
    : "";
  console.log(
    `${agent.name} finished. Review its changes before you commit.${resume}`
  );
};

const requireSetupOptions = (
  options: CliArguments,
  product: SetupProduct
): SetupOptions => {
  if (!options.setup) {
    throw new CliError("usage_error", `Run inth ${product.command} --help.`);
  }
  return options.setup;
};

// `inth init` asks the agent for the Inth SDK; `inth c15t` for c15t.
const agentSetupPlan = (
  product: SetupProduct,
  projectUrl: string,
  framework: InitFramework | undefined,
  sandbox?: InthAgentSandboxInfo
): { prompt: string } =>
  product.command === "init"
    ? createInthAgentSetupPlan({ framework, projectUrl, sandbox })
    : createAgentSetupPlan({
        backendURL: projectUrl,
        framework: asBoilerplateFramework(framework),
        mode: "hosted",
      });

type SetupFlags = ReturnType<typeof requireSetupOptions>;

const hasCompleteSandboxEnv = (
  cwd: string,
  envFile: string,
  projectUrl: string
): boolean => {
  const fullPath = join(cwd, envFile);
  if (!existsSync(fullPath)) {
    return false;
  }
  try {
    const content = readFileSync(fullPath, "utf-8");
    return (
      /^INTH_SECRET_KEY=.+$/mu.test(content) && content.includes(projectUrl)
    );
  } catch {
    return false;
  }
};

const persistAnonymousProvision = async (input: {
  apiOrigin: string;
  cwd: string;
  frameworkEnvVar: string | null;
  projectName: string;
  region: string;
  website?: string;
}) => {
  const existing = readClaimBreadcrumb(input.cwd);
  if (existing) {
    const existingExpiryMs = Date.parse(existing.expiresAt);
    if (!Number.isFinite(existingExpiryMs) || existingExpiryMs > Date.now()) {
      if (
        !hasCompleteSandboxEnv(input.cwd, existing.envFile, existing.projectUrl)
      ) {
        throw new CliError(
          "invalid_config",
          `${existingSandboxMessage(
            existing.projectUrl,
            formatExpirySummary(existing.expiresAt),
            authAudience()
          )} Its local credentials file (${existing.envFile}) is missing or incomplete.`
        );
      }
      return {
        envFile: existing.envFile,
        provisioned: {
          claimToken: existing.claimToken,
          expiresAt: existing.expiresAt,
          projectId: existing.projectId,
          projectName: existing.projectName,
          projectSlug: existing.projectSlug,
          projectUrl: existing.projectUrl,
          region: existing.region,
          registrationId: "",
          secretKey: "",
          userCode: existing.userCode,
          verificationUri: existing.verificationUri,
          website: existing.website ?? null,
        },
        reused: true,
      };
    }
  }
  assertLocalCredentialFilesSafe(input.cwd, LOCAL_SECRET_ENV_FILE);
  const provisioned = await provisionAnonymousProject(input.apiOrigin, {
    projectName: input.projectName,
    region: input.region,
    source: "inth-cli",
    website: input.website,
  });
  // Persist the claim breadcrumb before writing `.env.local` so the claim token
  // is never lost if the env write fails mid-flight.
  writeClaimBreadcrumb(input.cwd, {
    claimToken: provisioned.claimToken,
    envFile: LOCAL_SECRET_ENV_FILE,
    expiresAt: provisioned.expiresAt,
    frameworkEnvVar: input.frameworkEnvVar,
    projectId: provisioned.projectId,
    projectName: provisioned.projectName,
    projectSlug: provisioned.projectSlug,
    projectUrl: provisioned.projectUrl,
    region: provisioned.region,
    userCode: provisioned.userCode,
    verificationUri: provisioned.verificationUri,
    website: provisioned.website,
  });
  const envFile = writePrivateProjectEnv(input.cwd, {
    envFile: LOCAL_SECRET_ENV_FILE,
    frameworkEnvVar: input.frameworkEnvVar,
    projectUrl: provisioned.projectUrl,
    secretKey: provisioned.secretKey,
  });
  return { envFile, provisioned, reused: false };
};

const outputSetupPrompt = (input: {
  action: string;
  json: boolean;
  prompt: string;
  reminder?: string;
  jsonText: string;
}): void => {
  if (input.action === "copy" && !input.json) {
    const copied = copyPromptToClipboard(input.prompt);
    if (copied) {
      const suffix = input.reminder ? `\n\n${input.reminder}` : "";
      console.log(
        `Copied the Inth setup prompt to your clipboard. Paste it into your coding agent to finish setup.${suffix}`
      );
      return;
    }
    console.error(
      "Could not access a system clipboard utility; printing the setup prompt instead.\n"
    );
  }
  const text = input.reminder
    ? `${input.prompt}\n\n${input.reminder}`
    : input.prompt;
  printResult(input.json, text, input.jsonText);
};

const runAnonymousSetup = async (input: {
  agents: CodingAgent[];
  apiOrigin: string;
  cwd: string;
  detected: InitFramework | undefined;
  flags: SetupFlags;
  manifest: PackageManifest | undefined;
  options: CliArguments;
  product: SetupProduct;
  setup: Setup;
  signal: AbortSignal;
}): Promise<void> => {
  const action = await input.setup.action(input.agents, false);
  const projectName =
    input.flags.name ??
    input.flags.website ??
    defaultProjectName(input.manifest?.name, basename(input.cwd));
  const region = input.flags.region ?? UNCLAIMED_DEFAULT_REGION;
  const { website } = input.flags;
  const frameworkEnvVar = frameworkProjectUrlEnvVar(input.detected);
  if (input.flags.dryRun) {
    const plan = agentSetupPlan(
      input.product,
      "https://sandbox.inth.app",
      input.detected
    );
    outputSetupPrompt({
      action,
      json: input.options.json,
      jsonText: JSON.stringify({
        action,
        anonymous: true,
        dryRun: true,
        prompt: plan.prompt,
      }),
      prompt: plan.prompt,
      reminder: "Dry run: no temporary sandbox project was provisioned.",
    });
    return;
  }
  const requestedAgent =
    action === "agent" ? await input.setup.agent(input.agents) : undefined;
  const { envFile, provisioned, reused } = await persistAnonymousProvision({
    apiOrigin: input.apiOrigin,
    cwd: input.cwd,
    frameworkEnvVar,
    projectName,
    region,
    website,
  });
  const audience = authAudience();
  const claimCommand =
    audience.kind === "ci" ||
    (audience.kind === "remote" && audience.session === "cloud-sandbox")
      ? null
      : "npx @inth/cli login";
  const sandboxInfo: InthAgentSandboxInfo = {
    claimCommand,
    envFile,
    expiresAt: provisioned.expiresAt,
    userCode: provisioned.userCode || undefined,
    verificationUri: provisioned.verificationUri || undefined,
  };
  const plan = agentSetupPlan(
    input.product,
    provisioned.projectUrl,
    input.detected,
    sandboxInfo
  );
  const expirySummary = formatExpirySummary(provisioned.expiresAt);
  const claimReminder = reused
    ? existingSandboxMessage(provisioned.projectUrl, expirySummary, audience)
    : claimReminderMessage(expirySummary, envFile, audience);
  if (action === "agent" && requestedAgent) {
    console.error(claimReminder);
    await startAgent(
      requestedAgent,
      plan.prompt,
      input.cwd,
      provisioned.projectName,
      input.product,
      input.signal
    );
    console.error(`\n${claimReminder}`);
    return;
  }
  outputSetupPrompt({
    action,
    json: input.options.json,
    jsonText: JSON.stringify({
      action,
      anonymous: true,
      claim: {
        command: claimCommand,
        expiresAt: provisioned.expiresAt,
        userCode: provisioned.userCode || undefined,
        verificationUri: provisioned.verificationUri || undefined,
      },
      envFile,
      expiresAt: provisioned.expiresAt,
      project: {
        backendUrl: provisioned.projectUrl,
        id: provisioned.projectId,
        name: provisioned.projectName,
        region: provisioned.region,
      },
      prompt: plan.prompt,
      reused,
    }),
    prompt: plan.prompt,
    reminder: claimReminder,
  });
};

const canFallbackToAnonymousInit = (
  product: SetupProduct,
  flags: SetupFlags,
  options: CliArguments,
  apiOrigin: string | undefined
): apiOrigin is string =>
  product.command === "init" &&
  !flags.project &&
  !options.organization &&
  !options.token &&
  !process.env.INTH_TOKEN &&
  Boolean(apiOrigin);

const previewInit = (
  product: SetupProduct,
  action: string,
  json: boolean,
  detected: InitFramework | undefined,
  projectUrl = "https://example.inth.app"
): void => {
  const { prompt } = agentSetupPlan(product, projectUrl, detected);
  outputSetupPrompt({
    action,
    json,
    jsonText: JSON.stringify({ action, dryRun: true, prompt }),
    prompt,
    reminder: "Dry run: no project was created.",
  });
};

const resolveSetupOrganizationOrAnonymous = async (input: {
  agents: CodingAgent[];
  api: NativeApi;
  apiOrigin: string | undefined;
  context: NativeContext;
  cwd: string;
  detected: InitFramework | undefined;
  flags: SetupFlags;
  manifest: PackageManifest | undefined;
  options: CliArguments;
  product: SetupProduct;
  setup: Setup;
  signal: AbortSignal;
}): Promise<string | null> => {
  // A Go prompt can be verified entirely offline. Skip even the credential
  // store when there is no project to look up.
  if (input.detected === "go" && input.flags.dryRun && !input.flags.project) {
    const action = await input.setup.action(input.agents, false);
    previewInit(input.product, action, input.options.json, input.detected);
    return null;
  }

  try {
    const organization = await input.setup.organization(input.context);
    if (
      canFallbackToAnonymousInit(
        input.product,
        input.flags,
        input.options,
        input.apiOrigin
      )
    ) {
      await input.api.getMe();
    }
    return organization;
  } catch (error) {
    const isAuthError =
      (error instanceof CliError &&
        (error.code === "authentication_required" ||
          error.code === "authentication_expired" ||
          error.code === "credential_store_unavailable")) ||
      (error instanceof HttpError && error.status === 401);
    if (
      isAuthError &&
      canFallbackToAnonymousInit(
        input.product,
        input.flags,
        input.options,
        input.apiOrigin
      )
    ) {
      await runAnonymousSetup({ ...input, apiOrigin: input.apiOrigin });
      return null;
    }
    throw error;
  }
};

const createSetupHelper = (
  options: CliArguments,
  flags: SetupFlags,
  product: SetupProduct,
  api: NativeApi,
  signal: AbortSignal,
  allowInteractive: boolean
): Setup =>
  new Setup(options, flags, product, api, {
    organizations: nativeUI(signal, allowInteractive),
    ui: (title) =>
      nativeUI(signal, allowInteractive, title, false, `${product.name} setup`),
    wait: (ms) => sleep(ms, signal),
  });

const resolveSetupProduct = (command: string): SetupProduct =>
  SETUP_PRODUCTS[command === "init" ? "init" : "c15t"];

const finishAgentOrPromptSetup = async (input: {
  action: string;
  agents: CodingAgent[];
  backendURL: string;
  cwd: string;
  detected: InitFramework | undefined;
  json: boolean;
  product: SetupProduct;
  project: { backendUrl: string; id: string; name: string };
  requestedAgent: CodingAgent | undefined;
  setup: Setup;
  signal: AbortSignal;
}): Promise<boolean> => {
  if (
    input.action !== "agent" &&
    input.action !== "prompt" &&
    input.action !== "copy"
  ) {
    return false;
  }
  const plan = agentSetupPlan(input.product, input.backendURL, input.detected);
  if (input.action === "agent") {
    await startAgent(
      input.requestedAgent ?? (await input.setup.agent(input.agents)),
      plan.prompt,
      input.cwd,
      input.project.name,
      input.product,
      input.signal
    );
    return true;
  }
  outputSetupPrompt({
    action: input.action,
    json: input.json,
    jsonText: JSON.stringify({
      action: input.action,
      project: input.project,
      prompt: plan.prompt,
    }),
    prompt: plan.prompt,
  });
  return true;
};

const finishScaffoldSetup = async (input: {
  action: string;
  backendURL: string;
  cwd: string;
  detected: InitFramework | undefined;
  flags: SetupFlags;
  json: boolean;
  manifest: PackageManifest | undefined;
  product: SetupProduct;
  scaffold: ScaffoldCheck | undefined;
  setup: Setup;
  signal: AbortSignal;
  skipInstall: boolean;
  summary: { backendUrl: string; id: string; name: string };
}): Promise<void> => {
  const framework =
    input.scaffold?.framework ??
    (await input.setup.framework(asBoilerplateFramework(input.detected)));
  const manager = detectPackageManager(
    input.manifest?.packageManager,
    nearestLockfiles(input.cwd)
  );
  const args = ["setup", "--framework", framework];
  const generation = { generation: { backendURL: input.backendURL } };
  await input.setup.recover(input.cwd);
  const preview = await runGenerationWorkflow(args, generation, {
    cwd: input.cwd,
    inthRelease: input.product.inthRelease,
    signal: input.signal,
  });
  const pending = preview.plan.files.filter((file) => !file.exists).length;
  if (input.flags.dryRun) {
    printResult(
      input.json,
      planText(preview),
      JSON.stringify({
        action: input.action,
        framework,
        plan: publicGenerationPlan(preview.plan),
        project: input.summary,
      })
    );
    return;
  }
  if (!input.scaffold?.confirmed) {
    if (!input.json) {
      console.error(planText(preview));
    }
    await input.setup.confirm(
      pending,
      shouldInstall(input.skipInstall, preview.plan.dependencies)
    );
  }
  args.push("--apply");
  if (input.skipInstall) {
    args.push("--skip-install");
  }
  const result = await runGenerationWorkflow(args, generation, {
    cwd: input.cwd,
    inthRelease: input.product.inthRelease,
    packageManager: manager,
    signal: input.signal,
  });
  printResult(
    input.json,
    resultText(result, manager, input.product),
    JSON.stringify({
      action: input.action,
      created: result.created,
      framework,
      installed: result.installed,
      packageManager: manager,
      plan: publicGenerationPlan(result.plan),
      project: input.summary,
    })
  );
};

/** Run `inth init` or `inth c15t`, as `options.command` names. */
export const runSetup = async (
  options: CliArguments,
  api: NativeApi,
  context: NativeContext,
  signal: AbortSignal,
  allowInteractive: boolean,
  apiOrigin?: string
): Promise<void> => {
  const product = resolveSetupProduct(options.command);
  const flags = requireSetupOptions(options, product);
  const setup = createSetupHelper(
    options,
    flags,
    product,
    api,
    signal,
    allowInteractive
  );
  const cwd = process.cwd();
  const manifest = readManifest(cwd);
  const detected =
    flags.framework ??
    (product.command === "init"
      ? detectInitFramework(manifest, cwd)
      : scaffoldFramework(manifest, cwd));
  const agents = installedAgents();

  const activeOrganization = await resolveSetupOrganizationOrAnonymous({
    agents,
    api,
    apiOrigin,
    context,
    cwd,
    detected,
    flags,
    manifest,
    options,
    product,
    setup,
    signal,
  });
  if (!activeOrganization) {
    return;
  }

  if (product.command === "init" && flags.dryRun && !flags.project) {
    const action = await setup.action(agents, false);
    previewInit(product, action, options.json, detected);
    return;
  }

  const selection = await setup.chooseProject(
    activeOrganization,
    manifest,
    cwd
  );
  const scaffoldTarget = asBoilerplateFramework(detected);
  const action = await setup.action(
    agents,
    product.command !== "init" && canScaffold(manifest, scaffoldTarget)
  );
  if (product.command === "init" && flags.dryRun) {
    previewInit(
      product,
      action,
      options.json,
      detected,
      selection.project?.consent?.backendUrl ?? undefined
    );
    return;
  }
  // The installer refuses Windows, so write the files and print the command.
  const skipInstall = flags.skipInstall || process.platform === "win32";
  // Check and confirm everything local before creating a project.
  const requestedAgent =
    action === "agent" ? await setup.agent(agents) : undefined;
  let scaffold: ScaffoldCheck | undefined;
  if (action === "scaffold") {
    requireScaffoldApp(manifest, scaffoldTarget, product);
    scaffold = await setup.prepareScaffold(
      cwd,
      scaffoldTarget,
      selection,
      !skipInstall,
      signal
    );
    if (!scaffold.proceed) {
      return;
    }
  }
  const project =
    selection.project ??
    (await setup.create(activeOrganization, selection.name));
  const backendURL = await setup.backendURL(project);
  const summary = {
    backendUrl: backendURL,
    id: project.id,
    name: project.name,
  };
  if (
    await finishAgentOrPromptSetup({
      action,
      agents,
      backendURL,
      cwd,
      detected,
      json: options.json,
      product,
      project: summary,
      requestedAgent,
      setup,
      signal,
    })
  ) {
    return;
  }
  await finishScaffoldSetup({
    action,
    backendURL,
    cwd,
    detected,
    flags,
    json: options.json,
    manifest,
    product,
    scaffold,
    setup,
    signal,
    skipInstall,
    summary,
  });
};
