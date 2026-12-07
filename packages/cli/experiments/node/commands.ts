import "./file-identity.ts";
import { requireAccessPerson } from "../../src/agent-access-commands.ts";
import { runV2Write } from "../../src/agent-access-write-runner.ts";
import type { AgentAuth } from "../../src/agent-auth.ts";
import { runAgentCommand } from "../../src/agent-commands.ts";
import {
  agentEnvironment,
  agentStateDirectory,
} from "../../src/agent-environment.ts";
import { parseArguments } from "../../src/arguments.ts";
import type { CliArguments } from "../../src/arguments.ts";
import {
  AUTH_TIMEOUT_MINUTES,
  authAudience,
  hasInteractiveTty,
  notSignedInMessage,
  planBrowserLogin,
  signInStartedMessage,
} from "../../src/auth-context.ts";
import type { AuthAudience } from "../../src/auth-context.ts";
import { chatRetryDiagnostic, requireChatPerson } from "../../src/chat.ts";
import { CliError } from "../../src/cli-error.ts";
import { selectCommandConnection } from "../../src/connection-selection.ts";
import { colorEnabled, organizationReference } from "../../src/display.ts";
import { identitySummary } from "../../src/identity.ts";
import type { OrganizationUI } from "../../src/organizations.ts";
import {
  chooseOrganization,
  createdOrganizationMessage,
  terminalText,
} from "../../src/organizations.ts";
import {
  printResult,
  printHelp,
  requireInteractiveLogin,
} from "../../src/output.ts";
import {
  approveResource,
  approvalMessage,
} from "../../src/resource-approval.ts";
import {
  buildResourceRequest,
  optionValue,
  rawApiRequest,
  resourceCommand,
} from "../../src/resource-commands.ts";
import {
  saveResourceDownload,
  validateDownloadOutput,
} from "../../src/resource-download.ts";
import { prepareResourceInput } from "../../src/resource-input.ts";
import { runResourceUpload } from "../../src/resource-upload.ts";
import { runSkills } from "../../src/skills.ts";
import { ApiClient, apiKey } from "./api.ts";
import type { CredentialStore } from "./auth.ts";
import { Auth } from "./auth.ts";
import { openBrowser } from "./browser.ts";
import { HttpClient, systemClock } from "./http.ts";
import { listOrganizations, organizationUI } from "./organization-ui.ts";
import { httpsUrl } from "./protocol.ts";
import type { DeviceAuthorization } from "./protocol.ts";
import { formatResource } from "./resource-output.ts";
import { OrganizationContext, stateDirectory } from "./state.ts";

const DEFAULT_AUDIENCE: AuthAudience = { kind: "terminal" };

export const showDevice = async (
  device: DeviceAuthorization,
  noBrowser: boolean,
  audience: AuthAudience = DEFAULT_AUDIENCE,
  timeoutSeconds: number = AUTH_TIMEOUT_MINUTES * 60
): Promise<void> => {
  const approvalUrl = httpsUrl.parse(device.verification_uri_complete);
  // Restrict terminal output to printable ASCII; codes are issued for humans to transcribe.
  const userCode = device.user_code.replaceAll(/[^\u0020-\u007E]/gu, "");
  console.log(
    signInStartedMessage({
      approvalUrl,
      audience,
      timeoutSeconds: Math.min(device.expires_in, timeoutSeconds),
      userCode,
    })
  );
  if (!noBrowser && audience.kind !== "remote") {
    try {
      await openBrowser(approvalUrl);
    } catch {
      console.error(
        "Could not open your browser. Open the approval link above."
      );
    }
  }
};

const runAuthCommand = async (
  options: CliArguments,
  key: string | undefined,
  getStore: () => Promise<CredentialStore>,
  getAuth: () => Promise<Auth>,
  context: OrganizationContext,
  audience: AuthAudience
): Promise<void> => {
  if (key) {
    if (options.argument === "refresh") {
      throw new CliError(
        "usage_error",
        "Organization API keys cannot be refreshed."
      );
    }
    printResult(
      options.json,
      "Using an organization API key. Its validity has not been checked.",
      JSON.stringify({
        credentialPresent: true,
        credentialSource: "api_key",
        expiresAt: null,
        validated: false,
      })
    );
    return;
  }
  if (options.argument === "refresh") {
    const auth = await getAuth();
    await auth.refresh();
    printResult(
      options.json,
      "Refreshed the saved sign-in.",
      JSON.stringify({ credentialSource: "browser", refreshed: true })
    );
    return;
  }
  const store = await getStore();
  const saved = await store.exclusive(() => store.read());
  if (!saved) {
    throw new CliError("authentication_required", notSignedInMessage(audience));
  }
  printResult(
    options.json,
    `Saved browser sign-in. Access token expires ${new Date(saved.expires_at).toISOString()}.\nSession validity will be checked on the next API request.`,
    JSON.stringify({
      credentialPresent: true,
      credentialSource: "browser",
      expiresAt: saved.expires_at,
      organizationId: (await context.resolve(options.organization)) ?? null,
      validated: false,
    })
  );
};
export const selectLoginOrganization = async (
  options: CliArguments,
  api: ApiClient,
  context: OrganizationContext,
  ui: OrganizationUI
): Promise<void> => {
  const organizations = await listOrganizations(api);
  if (organizations.length === 0 && !options.organization) {
    console.log(
      "Create your first organization with inth org create --name <name> --slug <slug>."
    );
    return;
  }
  const currentDefault = await context.defaultOrganization();
  if (
    organizations.length > 1 &&
    !options.organization &&
    (!currentDefault ||
      !organizations.some((org) => org.id === currentDefault)) &&
    !ui.interactive
  ) {
    console.log(
      "Choose a default organization with inth switch <organization-id>, or pass --organization <organization-id>."
    );
    return;
  }
  const selected = await chooseOrganization(
    organizations,
    options.organization,
    currentDefault,
    ui
  );
  await context.select(selected);
  printResult(
    options.json,
    `Default organization: ${organizationReference(organizations, selected)}`,
    JSON.stringify({
      credentialSource: "browser",
      organizationId: selected,
    })
  );
};
const runLogout = async (
  options: CliArguments,
  key: string | undefined,
  getAuth: () => Promise<Auth>
): Promise<void> => {
  const auth = await getAuth();
  await auth.logout();
  let message = "Signed out.";
  if (key) {
    message +=
      "\nThe supplied API key remains active. Unset INTH_TOKEN or revoke the key in the dashboard.";
  }
  printResult(
    options.json,
    message,
    JSON.stringify({ apiKeyStillActive: Boolean(key), signedOut: true })
  );
};
const terminalColumns = (): number => process.stdout.columns || 80;
const runUploadCommand = async (
  options: CliArguments,
  api: ApiClient,
  context: OrganizationContext,
  signal: AbortSignal,
  apiOrigin: string
): Promise<boolean> => {
  if (!resourceCommand(options)?.upload) {
    return false;
  }
  const result = await runResourceUpload(
    options,
    {
      execute: (path, method, body, organization) =>
        api.execute(path, method, body, organization),
      uploadChat: (body, organization) => api.uploadChat(body, organization),
    },
    () => context.resolve(options.organization),
    signal,
    apiOrigin
  );
  printResult(options.json, result, result);
  return true;
};

const runWriteCommand = async (
  options: CliArguments,
  api: ApiClient,
  context: OrganizationContext,
  signal: AbortSignal
): Promise<boolean> => {
  if (!resourceCommand(options)?.writeSchema) {
    return false;
  }
  const request = buildResourceRequest(options);
  const result = await runV2Write(
    options,
    request,
    api,
    (organization) => context.resolve(organization),
    (message) =>
      organizationUI(
        signal,
        !options.json && !options.nonInteractive,
        message,
        "Action cancelled."
      )
  );
  printResult(
    options.json,
    result.split("\n").map(terminalText).join("\n"),
    result || "null"
  );
  return true;
};
const resourceDownloadType = (options: CliArguments): string | undefined =>
  resourceCommand(options)?.download ??
  (options.command === "api" && optionValue(options, "output") !== undefined
    ? "*/*"
    : undefined);
const runResourceCommand = async (
  options: CliArguments,
  api: ApiClient,
  context: OrganizationContext,
  signal: AbortSignal,
  apiOrigin: string
): Promise<boolean> => {
  if (await runWriteCommand(options, api, context, signal)) {
    return true;
  }
  if (await runUploadCommand(options, api, context, signal, apiOrigin)) {
    return true;
  }
  if (options.command === "org" && options.argument === "create") {
    const created = await api.createOrganization({
      name: options.name ?? "",
      slug: options.slug ?? "",
    });
    printResult(
      options.json,
      createdOrganizationMessage(created.data),
      JSON.stringify(created)
    );
    return true;
  }
  if (options.command === "api" || resourceCommand(options)) {
    const request =
      options.command === "api"
        ? rawApiRequest(options)
        : buildResourceRequest(options);
    const retry = chatRetryDiagnostic(options);
    if (retry) {
      console.error(retry);
    }
    const spec = resourceCommand(options);
    const organization = request.scoped
      ? await context.resolve(options.organization)
      : undefined;
    const binaryType = resourceDownloadType(options);
    if (binaryType) {
      const saved = await saveResourceDownload(
        options,
        await api.download(request.path, organization, binaryType),
        signal
      );
      printResult(
        options.json,
        options.command === "api"
          ? saved
          : `Saved download to ${terminalText(optionValue(options, "output") ?? "")}.`,
        saved
      );
      return true;
    }
    const result = await api.execute(
      request.path,
      request.method,
      request.body,
      organization,
      spec?.accept
    );
    const message = formatResource(options, result, {
      color: colorEnabled(Boolean(process.stdout.isTTY)),
      columns: terminalColumns(),
    });
    printResult(options.json, message, result || "null");
    return true;
  }
  return false;
};
const runWhoami = async (
  options: CliArguments,
  api: ApiClient,
  context: OrganizationContext
): Promise<void> => {
  const identity = await api.getMe(true);
  printResult(
    options.json,
    options.json
      ? ""
      : identitySummary(identity.data, {
          authMode: options.authMode,
          color: colorEnabled(Boolean(process.stdout.isTTY)),
          columns: terminalColumns(),
          profile: identity.profile,
          selectedOrganization: await context.resolve(options.organization),
        }),
    JSON.stringify(identity)
  );
};

const rejectNativeOnlyCommand = (options: CliArguments): void => {
  if (options.command === "update") {
    throw new CliError(
      "usage_error",
      "The Node reference cannot update itself. Use the native CLI."
    );
  }
};

export const run = async (
  args: string[],
  signal: AbortSignal,
  createAgent?: () => Promise<AgentAuth>
): Promise<void> => {
  const options = parseArguments(args);
  if (options.help || options.version || !options.command) {
    printHelp(
      options.json,
      options.version,
      options.command,
      options.argument,
      process.stdout.columns
    );
    return;
  }
  rejectNativeOnlyCommand(options);
  const allowInteractive = !options.json && !options.nonInteractive;
  if (options.command === "skills") {
    process.exitCode = await runSkills(
      options,
      signal,
      organizationUI(
        signal,
        allowInteractive,
        "Choose an Inth skill",
        "Skills selection cancelled."
      )
    );
    return;
  }
  const environment = agentEnvironment(
    process.env.INTH_DEV_API_ORIGIN,
    process.env.INTH_DEV_DASHBOARD_ORIGIN,
    options.authMode || "agent"
  );
  const key = apiKey(options.token, process.env.INTH_TOKEN);
  requireChatPerson(options, key);
  requireAccessPerson(options, key);
  await prepareResourceInput(options, signal);
  validateDownloadOutput(options);
  await approveResource(
    options,
    organizationUI(
      signal,
      allowInteractive,
      approvalMessage(options),
      "Action cancelled."
    )
  );
  const directory = agentStateDirectory(stateDirectory(), environment);
  const context = new OrganizationContext(directory, process.cwd());
  await selectCommandConnection(
    options,
    key,
    () => context.selectedConnection(),
    environment
  );
  const http = new HttpClient(
    (url, init) => fetch(url, init),
    systemClock(signal),
    signal,
    options.command !== "feedback"
  );
  const getStore = async () => {
    const { platformStore } = await import("./store.ts");
    return platformStore(directory);
  };
  const audience = authAudience();
  const getAuth = async () => new Auth(http, await getStore(), audience);
  const createPlatformAgent = async () => {
    const { agentAuth } = await import("./agent-auth.ts");
    return agentAuth(
      new HttpClient(
        (url, init) => fetch(url, init),
        http.clock,
        signal,
        false
      ),
      directory,
      environment
    );
  };
  let agent: Promise<AgentAuth> | undefined;
  const getAgent = () => (agent ??= (createAgent ?? createPlatformAgent)());
  const getSelectedAuth = () =>
    options.authMode === "agent" ? getAgent() : getAuth();
  const api = new ApiClient(http, getSelectedAuth, key, environment.apiOrigin);
  if (
    await runAgentCommand(
      options,
      getAgent,
      () => context.selectConnection("agent"),
      () => context.selectedConnection(),
      audience
    )
  ) {
    return;
  }
  if (
    await runResourceCommand(
      options,
      api,
      context,
      signal,
      environment.apiOrigin
    )
  ) {
    return;
  }
  switch (options.command) {
    case "login": {
      if (key) {
        printResult(
          options.json,
          "Using the supplied organization API key. No browser sign-in needed.",
          JSON.stringify({ credentialSource: "api_key", validated: false })
        );
        return;
      }
      const plan = planBrowserLogin(
        allowInteractive,
        hasInteractiveTty(),
        options.noBrowser,
        audience
      );
      requireInteractiveLogin(plan.allowed, plan.audience, !allowInteractive);
      const auth = await getAuth();
      await auth.login(
        {
          show: (device) =>
            showDevice(
              device,
              !plan.openBrowser,
              plan.audience,
              plan.timeoutSeconds
            ),
        },
        plan.timeoutSeconds
      );
      await context.selectConnection("browser");
      console.log("Signed in.");
      await selectLoginOrganization(
        options,
        api,
        context,
        organizationUI(signal, allowInteractive)
      );
      return;
    }
    case "logout": {
      await runLogout(options, key, getAuth);
      return;
    }
    case "auth": {
      await runAuthCommand(options, key, getStore, getAuth, context, audience);
      return;
    }
    case "whoami": {
      await runWhoami(options, api, context);
      return;
    }
    case "switch":
    case "link": {
      const organizations = await listOrganizations(api);
      const selected = await chooseOrganization(
        organizations,
        options.argument || options.organization,
        undefined,
        organizationUI(signal, allowInteractive)
      );
      await (options.command === "switch"
        ? context.select(selected)
        : context.link(selected));
      printResult(
        options.json,
        options.command === "switch"
          ? `Default organization: ${organizationReference(organizations, selected)}`
          : "Organization saved in .inth/project.json.",
        JSON.stringify({
          organizationId: selected,
          scope: options.command === "switch" ? "user" : "project",
        })
      );
      return;
    }
    default: {
      throw new CliError("usage_error", "Unknown command. Run inth --help.");
    }
  }
};
