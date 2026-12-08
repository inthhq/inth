import { parseCodemodsArguments } from "./c15t-codemods.ts";
import { parseSetupArguments, setupOptionTakesValue } from "./c15t.ts";
import type { SetupOptions } from "./c15t.ts";
import { CliError } from "./cli-error.ts";
import { COMMAND_METADATA, OPTION_METADATA } from "./command-metadata.ts";
import { parseDocumentArguments } from "./document.ts";
import type { DocumentHashArguments } from "./document.ts";
import { parseMcpOmitTools, parseMcpToolsets } from "./mcp-clients.ts";
import { parseMobileArguments } from "./mobile.ts";
import type { MobileSetupArguments } from "./mobile.ts";
import type { CodemodOptions } from "./native/c15t-codemods/command.ts";
import { terminalText } from "./organizations.ts";
import {
  buildResourceRequest,
  rawApiRequest,
  RESOURCE_COMMANDS,
} from "./resource-commands.ts";
import { parseSkillsArguments } from "./skills.ts";

export interface CliArguments {
  command: string;
  argument: string;
  id: string;
  values: { name: string; value: string }[];
  token?: string;
  authMode?: string;
  name?: string;
  slug?: string;
  organization?: string;
  noBrowser: boolean;
  json: boolean;
  nonInteractive: boolean;
  help: boolean;
  version: boolean;
  generatedClientMessageId?: string;
  preparedImageBytes?: Uint8Array;
  preparedImageMediaType?: string;
  skillsArguments?: string[];
  skillsBrowse?: boolean;
  skillsSourceExplicit?: boolean;
  // Set for `inth init` and `inth c15t`; `command` says which.
  setup?: SetupOptions;
  // Set for `inth c15t codemods`, which runs without sign-in or a project.
  c15tCodemods?: CodemodOptions;
  // Set for `inth mobile setup`, which runs without sign-in.
  mobile?: MobileSetupArguments;
  document?: DocumentHashArguments;
}

const validateCommandOptions = (result: CliArguments): void => {
  const { command } = result;
  for (const entry of result.values) {
    if (
      !(
        command === "api" &&
        ["method", "data", "data-file", "output"].includes(entry.name)
      ) &&
      !(
        command === "auth" &&
        result.argument === "complete" &&
        ["wait", "timeout"].includes(entry.name)
      ) &&
      !(
        command === "auth" &&
        result.argument === "start" &&
        ["email", "scopes", "yes"].includes(entry.name)
      ) &&
      !(
        (command === "login" ||
          (command === "claim" && result.argument !== "status")) &&
        ["name", "yes"].includes(entry.name)
      )
    ) {
      throw new CliError(
        "usage_error",
        `--${entry.name} is not available with ${command}.`
      );
    }
  }
  if (command === "api") {
    if (!result.argument) {
      throw new CliError(
        "usage_error",
        "Usage: inth api /v1/<path> [--method <method>] [--data <json>], or inth api GET /v1/<path> --output <new-file>"
      );
    }
    rawApiRequest(result);
  }
};

const validateMcpArguments = (result: CliArguments, count: number): void => {
  if (count > 2 || !["", "setup", "list", "remove"].includes(result.argument)) {
    throw new CliError(
      "usage_error",
      "Usage: inth mcp [setup|list|remove] [--agent <client>] [--scope project|global] [--toolsets <list>] [--omit-tools <list>]"
    );
  }
  if (result.token || result.organization || result.noBrowser) {
    throw new CliError(
      "usage_error",
      "MCP uses client OAuth. Token, organization, and browser-login flags do not apply."
    );
  }
  const isSetup = result.argument === "" || result.argument === "setup";
  for (const entry of result.values) {
    const spec = OPTION_METADATA.find((item) => item.name === entry.name);
    if (
      !["agent", "scope", "toolsets", "omit-tools", "dry-run"].includes(
        entry.name
      ) ||
      (entry.name === "dry-run" && result.argument === "list") ||
      (["toolsets", "omit-tools"].includes(entry.name) && !isSetup)
    ) {
      throw new CliError(
        "usage_error",
        `--${entry.name} is not available with this MCP command.`
      );
    }
    if (entry.name === "toolsets") {
      parseMcpToolsets(entry.value);
      continue;
    }
    if (entry.name === "omit-tools") {
      parseMcpOmitTools(entry.value);
      continue;
    }
    if (spec?.values.length && !spec.values.includes(entry.value)) {
      throw new CliError(
        "usage_error",
        `--${entry.name} must be one of: ${spec.values.join(", ")}.`
      );
    }
  }
};
const validateTelemetryArguments = (
  result: CliArguments,
  count: number
): void => {
  if (
    count !== 2 ||
    !["enable", "disable", "status"].includes(result.argument) ||
    result.token ||
    result.organization ||
    result.noBrowser ||
    result.values.length
  ) {
    throw new CliError(
      "usage_error",
      "Usage: inth telemetry <enable|disable|status> [--json]"
    );
  }
};
const validateUpdateArguments = (result: CliArguments, count: number): void => {
  if (
    count !== 1 ||
    result.token ||
    result.authMode ||
    result.organization ||
    result.noBrowser ||
    result.values.some((entry) => entry.name !== "check")
  ) {
    throw new CliError("usage_error", "Usage: inth update [--check] [--json]");
  }
  if (result.json && !result.values.length) {
    throw new CliError(
      "usage_error",
      "Updates print installer output as text. Use inth update --check --json to report available updates."
    );
  }
};
const validateCredentialMode = (result: CliArguments): void => {
  if (result.authMode && !["browser", "agent"].includes(result.authMode)) {
    throw new CliError("usage_error", "--auth must be browser or agent.");
  }
  if (result.authMode && ["mcp", "login"].includes(result.command)) {
    throw new CliError(
      "usage_error",
      "Use inth auth start for agent sign-in. --auth does not apply to login or MCP."
    );
  }
};
const validateAuthArguments = (result: CliArguments): void => {
  const timeout = result.values.find(
    (entry) => entry.name === "timeout"
  )?.value;
  if (
    timeout !== undefined &&
    (!result.values.some((entry) => entry.name === "wait") ||
      !/^\d+$/u.test(timeout) ||
      Number(timeout) < 1 ||
      Number(timeout) > 3600)
  ) {
    throw new CliError(
      "usage_error",
      "Use --timeout with --wait, from 1 to 3600 seconds."
    );
  }
  if (
    result.command === "auth" &&
    ![
      "status",
      "refresh",
      "start",
      "complete",
      "retry",
      "organizations",
    ].includes(result.argument)
  ) {
    throw new CliError(
      "usage_error",
      "Usage: inth auth <start|complete|retry|status|refresh|organizations>"
    );
  }
  if (
    result.command === "auth" &&
    ["start", "complete", "retry", "organizations"].includes(result.argument)
  ) {
    if (result.authMode === "browser" || result.organization) {
      throw new CliError(
        "usage_error",
        "This auth.md command does not accept browser or organization overrides."
      );
    }
    result.authMode = "agent";
  }
  if (
    result.command === "auth" &&
    result.argument === "start" &&
    (!result.values.some((entry) => entry.name === "email") ||
      !result.values.some((entry) => entry.name === "yes"))
  ) {
    throw new CliError(
      "usage_error",
      "Use inth auth start --email <email> [--scopes <scopes>] --yes. --yes confirms sending that email and the requested scopes to Inth for approval."
    );
  }
};
const validateHelpCommand = (result: CliArguments): void => {
  if (
    !COMMAND_METADATA.some(
      (entry) =>
        entry.command === result.command &&
        (!result.argument || !entry.action || entry.action === result.argument)
    )
  ) {
    throw new CliError(
      "usage_error",
      `Unknown command "${terminalText(`${result.command} ${result.argument}`.trim())}". Run inth --help.`
    );
  }
};

const validateClaimArgument = (result: CliArguments): void => {
  if (
    result.command === "claim" &&
    result.argument &&
    result.argument !== "status"
  ) {
    throw new CliError(
      "usage_error",
      "Usage: inth claim [status] [--organization <id>] [--name <name>] [--json]"
    );
  }
};

const validateArguments = (result: CliArguments, count: number): void => {
  if (result.version || !result.command) {
    return;
  }
  validateClaimArgument(result);
  if (result.help) {
    validateHelpCommand(result);
    return;
  }
  validateCredentialMode(result);
  if (result.command === "mcp") {
    validateMcpArguments(result, count);
    return;
  }
  if (result.command === "telemetry") {
    validateTelemetryArguments(result, count);
    return;
  }
  if (result.command === "update") {
    validateUpdateArguments(result, count);
    return;
  }
  const resource = RESOURCE_COMMANDS.some(
    (entry) => entry.command === result.command
  );
  if (count > (resource ? 3 : 2)) {
    throw new CliError("usage_error", "Too many arguments. Run inth --help.");
  }
  const { command } = result;
  if (command === "status" || command === "refresh") {
    throw new CliError(
      "usage_error",
      `Unknown command "${command}". Did you mean "inth auth ${command}"?`
    );
  }
  if (result.noBrowser && command !== "login") {
    throw new CliError(
      "usage_error",
      "--no-browser is only available with login."
    );
  }
  if (resource) {
    buildResourceRequest(result);
    return;
  }
  if (
    ![
      "login",
      "logout",
      "auth",
      "api",
      "switch",
      "link",
      "whoami",
      "claim",
    ].includes(command)
  ) {
    throw new CliError(
      "usage_error",
      'Unknown command. Run "inth --help" for available commands.'
    );
  }
  validateClaimArgument(result);
  if (["login", "logout", "whoami"].includes(command) && result.argument) {
    throw new CliError(
      "usage_error",
      `Usage: inth ${command}${command === "login" ? " [--no-browser] [--organization <id>]" : ""}`
    );
  }
  validateAuthArguments(result);
  validateCommandOptions(result);
};
const normalizeAccountSignIn = (result: CliArguments): void => {
  if (
    result.help ||
    result.version ||
    !["login", "signup"].includes(result.command)
  ) {
    return;
  }
  const email = result.values.some((entry) => entry.name === "email");
  const complete = result.values.some((entry) => entry.name === "complete");
  if (!email && !complete && result.command === "login") {
    return;
  }
  if (
    result.argument ||
    result.authMode === "browser" ||
    result.organization ||
    result.noBrowser
  ) {
    throw new CliError(
      "usage_error",
      "Use inth login --email <email> --json, or inth login --complete --json."
    );
  }
  if (
    complete &&
    result.values.some(
      (entry) => !["complete", "wait", "timeout"].includes(entry.name)
    )
  ) {
    throw new CliError(
      "usage_error",
      "Use inth login --complete without email, scopes, or approval options."
    );
  }
  if (!email && !complete) {
    throw new CliError(
      "usage_error",
      "Use inth signup --email <email> --json. The person creates their account on the approval page."
    );
  }
  result.command = "auth";
  result.argument = complete ? "complete" : "start";
  result.values = result.values.filter((entry) => entry.name !== "complete");
  if (!complete && !result.values.some((entry) => entry.name === "yes")) {
    result.values.push({ name: "yes", value: "true" });
  }
};
const normalizeRawRead = (result: CliArguments, count: number): number => {
  if (
    result.command !== "api" ||
    result.argument.toUpperCase() !== "GET" ||
    result.help
  ) {
    return count;
  }
  if (count !== 3 || !result.id) {
    throw new CliError(
      "usage_error",
      "Usage: inth api GET /v1/<path> [--output <new-file>]"
    );
  }
  if (result.values.some((entry) => entry.name === "method")) {
    throw new CliError(
      "usage_error",
      "Use positional GET or --method, not both."
    );
  }
  result.argument = result.id;
  result.id = "";
  result.values.push({ name: "method", value: "GET" });
  return count - 1;
};
const setOption = (
  result: CliArguments,
  option: string,
  value: string
): void => {
  if (option === "token") {
    if (result.token !== undefined) {
      throw new CliError("usage_error", "Use --token only once.");
    }
    result.token = value;
  } else if (option === "auth") {
    if (result.authMode) {
      throw new CliError("usage_error", "Use --auth only once.");
    }
    result.authMode = value;
  } else if (option === "organization") {
    if (result.organization !== undefined) {
      throw new CliError("usage_error", "Use --organization only once.");
    }
    result.organization = value;
  } else {
    // Skills consumes repeated leading agents before general validation.
    if (
      option !== "agent" &&
      result.values.some((entry) => entry.name === option)
    ) {
      throw new CliError("usage_error", `Use --${option} only once.`);
    }
    result.values.push({ name: option, value });
    if (option === "name") {
      result.name = value;
    }
    if (option === "slug") {
      result.slug = value;
    }
  }
};

const consumeOption = (
  result: CliArguments,
  args: string[],
  index: number,
  arg: string
): number => {
  const equals = arg.indexOf("=");
  const option = (equals === -1 ? arg : arg.slice(0, equals)).slice(2);
  if (
    !arg.startsWith("--") ||
    !OPTION_METADATA.some(
      (entry) => entry.name === option && entry.type !== "boolean"
    )
  ) {
    throw new CliError(
      "usage_error",
      `Unknown option "${terminalText(equals === -1 ? arg : arg.slice(0, equals))}". Run inth ${result.command ? `${terminalText(result.command)} ` : ""}--help for available options.`
    );
  }
  if (equals === -1 && index + 1 >= args.length) {
    throw new CliError("usage_error", `Provide a value for --${option}.`);
  }
  const value = equals === -1 ? args[index + 1] : arg.slice(equals + 1);
  if (
    value === undefined ||
    (value.startsWith("--") && !(option === "message" && equals !== -1)) ||
    (!value && !["description", "query", "message"].includes(option))
  ) {
    throw new CliError("usage_error", `Provide a value for --${option}.`);
  }
  setOption(result, option, value);
  return equals === -1 ? index + 1 : index;
};

// Options without values. setOption records them with the value "true".
const SWITCHES = new Set([
  "--dry-run",
  "--yes",
  "--complete",
  "--wait",
  "--check",
  "--unassign",
]);

// Options before a command with its own parser were already consumed; hand
// them back so that parser applies or rejects them instead of dropping them.
const leadingOptions = (result: CliArguments): string[] => {
  const leading = result.values.map((entry) =>
    SWITCHES.has(`--${entry.name}`)
      ? `--${entry.name}`
      : `--${entry.name}=${entry.value}`
  );
  result.values = [];
  return leading;
};

// Commands that parse their own arguments. Returns whether `arg` was one.
const parseSubcommand = (
  result: CliArguments,
  arg: string,
  rest: string[]
): boolean => {
  if (arg === "skills") {
    result.command = "skills";
    parseSkillsArguments(result, rest);
    return true;
  }
  if (arg === "mobile") {
    result.command = "mobile";
    result.mobile = parseMobileArguments(result, [
      ...leadingOptions(result),
      ...rest,
    ]);
    return true;
  }
  if (arg === "document") {
    result.command = "document";
    result.document = parseDocumentArguments(result, [
      ...leadingOptions(result),
      ...rest,
    ]);
    return true;
  }
  if (arg === "init") {
    result.command = "init";
    result.setup = parseSetupArguments(
      result,
      [...leadingOptions(result), ...rest],
      "init"
    );
    return true;
  }
  if (arg === "c15t") {
    result.command = "c15t";
    const args = [...leadingOptions(result), ...rest];
    // The first word that is not an option's value names the action.
    const action = args.findIndex(
      (entry, index) =>
        !entry.startsWith("-") && !setupOptionTakesValue(args[index - 1] ?? "")
    );
    if (args[action] === "codemods") {
      result.argument = "codemods";
      result.c15tCodemods = parseCodemodsArguments(
        result,
        args.filter((_entry, index) => index !== action)
      );
      return true;
    }
    result.setup = parseSetupArguments(result, args, "c15t");
    return true;
  }
  return false;
};

export const parseArguments = (args: string[]): CliArguments => {
  const result: CliArguments = {
    argument: "",
    command: "",
    help: false,
    id: "",
    json: false,
    noBrowser: false,
    nonInteractive: false,
    values: [],
    version: false,
  };
  const positional: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? "";
    if (arg === "--help" || arg === "-h") {
      result.help = true;
    } else if (arg === "--version" || arg === "-v") {
      result.version = true;
    } else if (arg === "--no-browser") {
      result.noBrowser = true;
    } else if (SWITCHES.has(arg)) {
      setOption(result, arg.slice(2), "true");
    } else if (arg === "--json") {
      result.json = true;
    } else if (arg === "--non-interactive") {
      result.nonInteractive = true;
    } else if (arg.startsWith("-")) {
      index = consumeOption(result, args, index, arg);
    } else {
      positional.push(arg);
      if (
        positional.length === 1 &&
        parseSubcommand(result, arg, args.slice(index + 1))
      ) {
        return result;
      }
    }
  }
  result.command = positional[0] ?? "";
  result.argument = positional[1] ?? "";
  result.id = positional[2] ?? "";
  normalizeAccountSignIn(result);
  if (result.values.filter((entry) => entry.name === "agent").length > 1) {
    throw new CliError("usage_error", "Use --agent only once.");
  }
  validateArguments(result, normalizeRawRead(result, positional.length));
  return result;
};
