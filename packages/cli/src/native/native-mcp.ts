/* eslint-disable no-await-in-loop -- Each client is inspected in order; writes use a per-file lock. */
import { createHash } from "node:crypto";
import { lstatSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
// eslint-disable-next-line unicorn/import-style -- Scriptc requires named path imports.
import { dirname, join } from "node:path";

import type { CliArguments } from "../arguments.ts";
import { CliError } from "../cli-error.ts";
import { colorEnabled } from "../display.ts";
import {
  MCP_CLIENTS,
  MCP_URL,
  mcpClientName,
  mcpLocation,
  mcpSupportsProject,
  mcpTomlHeaders,
  parseMcpOmitTools,
  parseMcpToolsets,
} from "../mcp-clients.ts";
import type {
  McpClient,
  McpEnvironment,
  McpLocation,
  McpServerOptions,
  McpTomlHeaders,
  McpToolset,
} from "../mcp-clients.ts";
import { editMcpJson, mcpJsonKey } from "../mcp-json.ts";
import type { ConfigEdit } from "../mcp-json.ts";
import { mcpNextStep, mcpSummary } from "../mcp-output.ts";
import type { McpResult } from "../mcp-output.ts";
import { editMcpToml } from "../mcp-toml.ts";
import { printResult } from "../output.ts";
import { nativeStateDirectory } from "../platform.ts";
import { optionValue } from "../resource-commands.ts";
import {
  lockAcquire,
  lockRelease,
  mcpTomlStatus,
  outputColumns,
  prepareDirectory,
  writeMcpConfig,
} from "./native-bindings.ts";
import { nativeUI } from "./native-ui.ts";

const configLock = async (filename: string): Promise<number> => {
  const state = nativeStateDirectory();
  await mkdir(dirname(state), { recursive: true });
  const directory = join(state, "mcp-locks");
  if (prepareDirectory(state) !== 0 || prepareDirectory(directory) !== 0) {
    throw new CliError(
      "config_busy",
      "Cannot create a private configuration lock directory."
    );
  }
  const normalized =
    process.platform === "win32" ? filename.toLowerCase() : filename;
  const name = createHash("sha256").update(normalized).digest("hex");
  return lockAcquire(join(directory, name));
};
const missing = (error: Error): boolean => error.message.startsWith("ENOENT:");
const read = async (path: string): Promise<string> => {
  try {
    const info = lstatSync(path);
    if (
      !info.isFile() ||
      info.isSymbolicLink() ||
      info.size > 4 * 1024 * 1024
    ) {
      throw new CliError(
        "invalid_config",
        "Client configuration must be a regular file smaller than 4 MB."
      );
    }
    return await readFile(path, "utf-8");
  } catch (error) {
    if (error instanceof Error && missing(error)) {
      return "";
    }
    throw error;
  }
};
const chooseTargets = async (
  options: CliArguments,
  signal: AbortSignal
): Promise<{ agents: McpClient[]; scope: string }> => {
  const action = options.argument || "setup";
  let agent = optionValue(options, "agent");
  let scope = optionValue(options, "scope");
  const ui = nativeUI(
    signal,
    !options.json && !options.nonInteractive,
    "Choose an MCP client",
    false
  );
  if (action !== "list" && (!agent || !scope)) {
    if (!ui.interactive) {
      throw new CliError(
        "interaction_required",
        "Provide --agent and --scope project|global. Example: inth mcp setup --agent cursor --scope project --json."
      );
    }
    if (!agent) {
      agent = await ui.select(
        MCP_CLIENTS.map((name) => ({
          id: name,
          name: mcpClientName(name),
          role: "",
          slug: name,
        }))
      );
    }
    if (!scope && !mcpSupportsProject(agent)) {
      scope = "global";
    }
    if (!scope) {
      scope = await nativeUI(
        signal,
        true,
        "Choose where to configure Inth MCP",
        false
      ).select([
        { id: "project", name: "This project", role: "", slug: "project" },
        { id: "global", name: "All projects", role: "", slug: "global" },
      ]);
    }
  }
  const selectedScope =
    scope || (agent && !mcpSupportsProject(agent) ? "global" : "project");
  const client = MCP_CLIENTS.find((value) => value === agent);
  if (agent && !client) {
    throw new CliError("usage_error", "Unknown MCP client.");
  }
  const agents = client
    ? [client]
    : MCP_CLIENTS.filter(
        (value) => selectedScope === "global" || mcpSupportsProject(value)
      );
  return { agents, scope: selectedScope };
};
const editStatus = (
  changed: boolean,
  dryRun: boolean,
  remove: boolean
): string => {
  if (!changed) {
    return "unchanged";
  }
  if (dryRun) {
    return remove ? "would-remove" : "would-add";
  }
  return remove ? "removed" : "configured";
};
interface McpFilterSelection {
  explicitFilter: boolean;
  omitTools?: string[];
  serverOptions: McpServerOptions;
  tomlHeaders: McpTomlHeaders;
  toolsets?: McpToolset[];
}

interface McpPayload {
  authentication: string;
  connectionVerified: boolean;
  dryRun: boolean;
  omitTools?: string[];
  results: McpResult[];
  server: string;
  toolsets?: string[];
  url: string;
}

const resolveFilterSelection = (options: CliArguments): McpFilterSelection => {
  const rawToolsets = optionValue(options, "toolsets");
  const rawOmitTools = optionValue(options, "omit-tools");
  const toolsets =
    rawToolsets === undefined ? undefined : parseMcpToolsets(rawToolsets);
  const omitTools =
    rawOmitTools === undefined ? undefined : parseMcpOmitTools(rawOmitTools);
  const serverOptions: McpServerOptions = {};
  if (toolsets !== undefined) {
    serverOptions.toolsets = toolsets;
  }
  if (omitTools !== undefined) {
    serverOptions.omitTools = omitTools;
  }
  return {
    explicitFilter: toolsets !== undefined || omitTools !== undefined,
    omitTools,
    serverOptions,
    tomlHeaders: mcpTomlHeaders(serverOptions),
    toolsets,
  };
};

const mcpEnvironment = (): McpEnvironment => ({
  appData: process.env.APPDATA,
  clineHome: process.env.CLINE_DIR,
  codexHome: process.env.CODEX_HOME,
  cwd: process.cwd(),
  grokHome: process.env.GROK_HOME,
  home: homedir(),
  kimiHome: process.env.KIMI_CODE_HOME,
  piHome: process.env.PI_CODING_AGENT_DIR,
  platform: process.platform,
  xdgConfig: process.env.XDG_CONFIG_HOME,
});

const resolveExistingCandidate = (location: McpLocation): void => {
  for (const candidate of location.candidates) {
    try {
      lstatSync(candidate);
      location.path = candidate;
      return;
    } catch (error) {
      if (!(error instanceof Error) || !missing(error)) {
        throw error;
      }
    }
  }
};

const writeLockedConfig = async (
  filename: string,
  original: string,
  next: string,
  signal: AbortSignal
): Promise<void> => {
  await mkdir(dirname(filename), { recursive: true });
  const lock = await configLock(filename);
  if (lock < 0) {
    throw new CliError(
      "config_busy",
      "Cannot lock the client configuration. Close other setup commands and retry."
    );
  }
  try {
    if ((await read(filename)) !== original) {
      throw new CliError(
        "config_conflict",
        "Client configuration changed during setup. Retry the command."
      );
    }
    signal.throwIfAborted();
    if (writeMcpConfig(filename, next) !== 0) {
      throw new CliError(
        "config_write_failed",
        "Cannot save the client configuration."
      );
    }
    if ((await read(filename)) !== next) {
      throw new CliError(
        "config_conflict",
        "The client configuration changed after saving. Retry setup after closing other configuration tools."
      );
    }
  } finally {
    lockRelease(lock);
  }
};

const withFilterMetadata = (entry: McpResult, edit: ConfigEdit): McpResult => {
  if (edit.toolsets && edit.toolsets.length > 0) {
    entry.toolsets = edit.toolsets;
  }
  if (edit.omitTools && edit.omitTools.length > 0) {
    entry.omitTools = edit.omitTools;
  }
  return entry;
};

const processMcpClient = async (
  client: McpClient,
  selectedScope: string,
  action: string,
  dryRun: boolean,
  environment: McpEnvironment,
  filters: McpFilterSelection,
  signal: AbortSignal
): Promise<McpResult> => {
  signal.throwIfAborted();
  const location = mcpLocation(
    client,
    selectedScope,
    environment,
    action === "setup" ? filters.serverOptions : undefined
  );
  resolveExistingCandidate(location);
  const original = await read(location.path);
  if (location.format === "json") {
    location.key = mcpJsonKey(original, client, location.key);
  }
  const remove = action === "remove" || action === "list";
  const updateFilter = action === "setup" && filters.explicitFilter;
  const edit =
    location.format === "toml"
      ? editMcpToml(
          original,
          remove,
          (value) => mcpTomlStatus(value),
          action === "list",
          filters.tomlHeaders,
          updateFilter
        )
      : editMcpJson(
          original,
          location.key,
          location.config,
          remove,
          action === "list",
          updateFilter
        );
  if (action === "list") {
    return withFilterMetadata(
      {
        agent: client,
        changed: false,
        nextStep: null,
        path: location.path,
        scope: selectedScope,
        status: edit.configured ? "configured" : "not-configured",
        url: edit.url ?? location.url,
      },
      edit
    );
  }
  if (edit.changed && !dryRun) {
    await writeLockedConfig(location.path, original, edit.source, signal);
  }
  return withFilterMetadata(
    {
      agent: client,
      changed: edit.changed && !dryRun,
      nextStep: mcpNextStep(
        client,
        selectedScope,
        action,
        dryRun,
        filters.toolsets,
        filters.omitTools
      ),
      path: location.path,
      scope: selectedScope,
      status: editStatus(edit.changed, dryRun, remove),
      url: edit.url ?? location.url,
    },
    edit
  );
};

export const runMcp = async (
  options: CliArguments,
  signal: AbortSignal
): Promise<void> => {
  const action = options.argument || "setup";
  const dryRun = optionValue(options, "dry-run") === "true";
  const filters = resolveFilterSelection(options);
  const { agents, scope: selectedScope } = await chooseTargets(options, signal);
  const environment = mcpEnvironment();
  const results: McpResult[] = [];
  for (const client of agents) {
    results.push(
      await processMcpClient(
        client,
        selectedScope,
        action,
        dryRun,
        environment,
        filters,
        signal
      )
    );
  }
  const topUrl =
    results.length === 1 && results[0]?.url ? results[0].url : MCP_URL;
  const payload: McpPayload = {
    authentication: "client-oauth",
    connectionVerified: false,
    dryRun,
    results,
    server: "inth",
    url: topUrl,
  };
  if (
    filters.toolsets &&
    filters.toolsets.length > 0 &&
    !filters.toolsets.includes("all")
  ) {
    payload.toolsets = filters.toolsets;
  }
  if (filters.omitTools && filters.omitTools.length > 0) {
    payload.omitTools = filters.omitTools;
  }
  printResult(
    options.json,
    mcpSummary(results, action, dryRun, environment, {
      color: colorEnabled(Boolean(process.stdout.isTTY)),
      columns: outputColumns(),
    }),
    JSON.stringify(payload)
  );
};
