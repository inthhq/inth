/* eslint-disable require-await -- Browser approval implements the shared asynchronous login UI contract. */
import "./native/native-file-identity.ts";
import { mkdirSync } from "node:fs";
// eslint-disable-next-line unicorn/import-style -- Scriptc requires named node:path imports.
import { dirname, join } from "node:path";

import { requireAccessPerson } from "./agent-access-commands.ts";
import { runV2Write } from "./agent-access-write-runner.ts";
import { AgentAuth } from "./agent-auth.ts";
import { runAgentCommand } from "./agent-commands.ts";
import { agentEnvironment, agentStateDirectory } from "./agent-environment.ts";
import type { AccessTokenProvider } from "./agent-types.ts";
import { apiKey } from "./api-options.ts";
import type { CliArguments } from "./arguments.ts";
import { parseArguments } from "./arguments.ts";
import {
  authAudience,
  hasInteractiveTty,
  notSignedInMessage,
  planBrowserLogin,
  signInStartedMessage,
} from "./auth-context.ts";
import type { AuthAudience } from "./auth-context.ts";
import { AuthFlow } from "./auth-flow.ts";
import { c15tCodemodsHelp } from "./c15t-codemods.ts";
import { c15tHelp, initHelp } from "./c15t.ts";
import { chatRetryDiagnostic, requireChatPerson } from "./chat.ts";
import { CliError } from "./cli-error.ts";
import { selectCommandConnection } from "./connection-selection.ts";
import { colorEnabled, organizationReference } from "./display.ts";
import { hashDocument } from "./document.ts";
import { diagnosticStep, startErrorDiagnostics } from "./error-diagnostics.ts";
import { helpCommands } from "./help.ts";
import { HttpError } from "./http-error.ts";
import { identitySummary } from "./identity.ts";
import { runCodemods } from "./native/c15t-codemods/command.ts";
import { mobileSetupMessage, runMobileSetup } from "./native/mobile/setup.ts";
import { NativeApi, apiOutput } from "./native/native-api.ts";
import {
  openBrowser,
  outputColumns,
  prepareDirectory,
  productionBuild,
} from "./native/native-bindings.ts";
import { runSetup } from "./native/native-c15t.ts";
import { nativeClock, nativeHttp } from "./native/native-http.ts";
import { NativeKeychain } from "./native/native-keychain.ts";
import { runMcp } from "./native/native-mcp.ts";
import { httpsUrl, responseError } from "./native/native-protocol.ts";
import { formatNativeResource } from "./native/native-resource-output.ts";
import { reportUnexpectedError } from "./native/native-sentry.ts";
import { NativeContext } from "./native/native-state.ts";
import { NativeStore } from "./native/native-store.ts";
import {
  NativeTelemetry,
  telemetryDisabled,
} from "./native/native-telemetry.ts";
import { nativeUI } from "./native/native-ui.ts";
import {
  currentInstallMethod,
  runUpdate,
  UpdateNotifier,
} from "./native/native-update.ts";
import type { Organization } from "./organizations.ts";
import {
  chooseOrganization,
  createdOrganizationMessage,
  terminalText,
} from "./organizations.ts";
import {
  printResult,
  printHelp,
  reportError,
  requireInteractiveLogin,
} from "./output.ts";
import { nativeStateDirectory } from "./platform.ts";
import { approveResource, approvalMessage } from "./resource-approval.ts";
import {
  buildResourceRequest,
  optionValue,
  rawApiRequest,
  resourceCommand,
} from "./resource-commands.ts";
import {
  saveResourceDownload,
  validateDownloadOutput,
} from "./resource-download.ts";
import { prepareResourceInput } from "./resource-input.ts";
import { runResourceUpload } from "./resource-upload.ts";
import { agentSandbox, sandboxError } from "./sandbox.ts";
import { runSkills } from "./skills.ts";
import {
  telemetryCommand,
  telemetryError,
  telemetryPayload,
} from "./telemetry.ts";
import {
  assertLocalCredentialFilesSafe,
  fetchClaimStatus,
  formatClaimStatusLabel,
  formatExpirySummary,
  readClaimBreadcrumb,
  readEffectiveProjectUrl,
  removeClaimBreadcrumb,
  writePrivateProjectEnv,
} from "./unclaimed-claim.ts";
import type { ClaimProjectResult } from "./unclaimed-claim.ts";
import type { InstallMethod } from "./update.ts";
import { updateChecksDisabled, updateNoticeMethod } from "./update.ts";

let telemetryToken = "";
let knownTelemetryUser = "";
const observeCredential = (token: string): void => {
  if (token !== telemetryToken) {
    knownTelemetryUser = "";
  }
  telemetryToken = token;
};
const observeIdentity = (token: string, userId: string): void => {
  observeCredential(token);
  knownTelemetryUser = userId;
};
const controller = new AbortController();
process.once("SIGINT", () => controller.abort());
process.once("SIGTERM", () => controller.abort());
const slugifyOrganizationName = (name: string): string => {
  const base = name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, "-")
    .replaceAll(/^-+|-+$/gu, "")
    .slice(0, 20)
    .replaceAll(/-+$/gu, "");
  return base.length >= 3 ? base : "my-org";
};

const promptLineFromTerminal = async (
  question: string,
  signal: AbortSignal
): Promise<string> => {
  signal.throwIfAborted();
  process.stderr.write(question);
  let buffer = "";
  for await (const chunk of process.stdin) {
    signal.throwIfAborted();
    // SAFETY: Node and Scriptc yield byte buffers from stdin without setEncoding.
    buffer += Buffer.from(chunk as Uint8Array).toString("utf-8");
    const newlineIndex = buffer.search(/\r?\n/u);
    if (newlineIndex !== -1) {
      process.stdin.pause();
      return buffer.slice(0, newlineIndex).trim();
    }
  }
  return buffer.trim();
};

const createFirstOrganizationIfInteractive = async (
  api: NativeApi,
  allowInteractive: boolean,
  jsonOutput: boolean,
  signal: AbortSignal
): Promise<Organization | null> => {
  if (
    jsonOutput ||
    !allowInteractive ||
    !process.stdin.isTTY ||
    !process.stderr.isTTY
  ) {
    return null;
  }
  const decision = await nativeUI(
    signal,
    allowInteractive,
    "You don't have an organization yet",
    false
  ).select([
    {
      id: "create",
      name: "Create your first organization now",
      role: "",
      slug: "",
    },
    { id: "skip", name: "Skip for now", role: "", slug: "" },
  ]);
  if (decision !== "create") {
    return null;
  }
  const name = await promptLineFromTerminal("Organization name: ", signal);
  if (!name) {
    throw new CliError("usage_error", "Organization name cannot be empty.");
  }
  const slug = slugifyOrganizationName(name);
  const created = await api.createOrganization({ name, slug });
  console.error(
    `Created organization ${created.data.name} (${created.data.slug}).`
  );
  return {
    id: created.data.id,
    name: created.data.name,
    role: created.data.role,
    slug: created.data.slug,
  };
};

interface ClaimApiErrorBody {
  error?: {
    details?: { reason?: string };
    message?: string;
  };
}

interface ClaimApiSuccessBody {
  data?: ClaimProjectResult;
}

interface ParsedClaimError {
  message: string;
  reason: string;
}

interface ClaimProjectRequestBody {
  claimToken: string;
  organizationId: string;
  projectName?: string;
  website?: string;
}

const parseClaimError = (body: string, status: number): ParsedClaimError => {
  const fallback = `Could not claim project (HTTP ${status}).`;
  try {
    // SAFETY: External API error payload; optional properties are read with fallback defaults.
    const parsed = JSON.parse(body) as ClaimApiErrorBody;
    return {
      message: parsed.error?.message ?? fallback,
      reason: parsed.error?.details?.reason ?? "",
    };
  } catch {
    return { message: fallback, reason: "" };
  }
};

const confirmInteractiveClaim = async (input: {
  allowInteractive: boolean;
  autoConfirm: boolean;
  envFile: string;
  explicit: boolean;
  jsonOutput: boolean;
  organizationLabel: string;
  projectName: string;
}): Promise<boolean> => {
  if (input.autoConfirm) {
    return true;
  }
  if (
    input.jsonOutput ||
    !input.allowInteractive ||
    !process.stdin.isTTY ||
    !process.stderr.isTTY
  ) {
    if (!input.explicit) {
      if (!input.jsonOutput) {
        console.error(
          `Skipped claiming "${terminalText(input.projectName)}" without confirmation. Run "npx inth claim --yes" to claim it.`
        );
      }
      return false;
    }
    return true;
  }
  const choice = await nativeUI(
    controller.signal,
    input.allowInteractive,
    `Claim sandbox "${terminalText(input.projectName)}" into ${input.organizationLabel}?`,
    false,
    `Updates ${input.envFile} and rotates INTH_SECRET_KEY.`
  ).select([
    { id: "claim", name: "Claim project", role: "", slug: "" },
    { id: "skip", name: "Skip for now", role: "", slug: "" },
  ]);
  if (choice !== "claim") {
    console.error(
      `Skipped claiming "${terminalText(input.projectName)}". Run "npx inth claim" when ready.`
    );
    return false;
  }
  return true;
};

const handleClaimConflict = (input: {
  claimToken: string;
  cwd: string;
  dashboardOrigin: string;
  envFile: string;
  explicit: boolean;
  jsonOutput: boolean;
  projectId: string;
  responseBody: string;
}): boolean => {
  const { message: errorMessage, reason } = parseClaimError(
    input.responseBody,
    409
  );
  const isAlreadyClaimed =
    reason === "already_claimed" ||
    errorMessage.toLowerCase().includes("already been claimed");
  if (isAlreadyClaimed) {
    const latest = readClaimBreadcrumb(input.cwd);
    if (latest?.claimToken === input.claimToken) {
      removeClaimBreadcrumb(input.cwd);
    }
    const message = `This sandbox project was already claimed. Removed stale .inth/claim.json. Warning: ${input.envFile} still holds the revoked temporary key and old URL—update ${input.envFile} with the new project URL and a runtime key from ${input.dashboardOrigin}/dashboard.`;
    printResult(
      input.jsonOutput,
      message,
      JSON.stringify({
        alreadyClaimed: true,
        envFile: input.envFile,
        envFileNeedsUpdate: true,
        projectId: input.projectId,
      })
    );
    return true;
  }
  if (!input.explicit) {
    console.error(
      `Signed in, but could not auto-claim sandbox: ${errorMessage} Run "npx inth claim" to retry.`
    );
    return false;
  }
  throw new CliError("command_failed", errorMessage, 409);
};

const parseClaimSuccessResponse = (
  body: string
): NonNullable<ClaimApiSuccessBody["data"]> => {
  let parsed: ClaimApiSuccessBody;
  try {
    // SAFETY: External API claim response; verified for `data.canonicalProjectUrl` immediately below.
    parsed = JSON.parse(body) as ClaimApiSuccessBody;
  } catch {
    throw new CliError("invalid_response", "Invalid project claim response.");
  }
  if (!parsed?.data?.canonicalProjectUrl?.trim()) {
    throw new CliError(
      "invalid_response",
      "Invalid project claim response (missing canonicalProjectUrl). Kept .inth/claim.json so you can verify status with `npx inth claim status`."
    );
  }
  return parsed.data;
};

const finalizeClaimedProjectEnv = (input: {
  breadcrumb: {
    claimToken: string;
    envFile: string;
    frameworkEnvVar: string | null;
    projectUrl: string;
  };
  claimed: NonNullable<ClaimApiSuccessBody["data"]>;
  cwd: string;
  dashboardOrigin: string;
}): string => {
  const latestBreadcrumb = readClaimBreadcrumb(input.cwd);
  const breadcrumbStillMatches =
    latestBreadcrumb?.claimToken === input.breadcrumb.claimToken;
  const currentUrlAfterClaim = readEffectiveProjectUrl(
    input.cwd,
    input.breadcrumb.envFile,
    input.breadcrumb.frameworkEnvVar
  );
  const envStillMatches =
    !currentUrlAfterClaim ||
    currentUrlAfterClaim === input.breadcrumb.projectUrl;
  if (breadcrumbStillMatches && envStillMatches) {
    writePrivateProjectEnv(input.cwd, {
      envFile: input.breadcrumb.envFile,
      frameworkEnvVar: input.breadcrumb.frameworkEnvVar,
      projectUrl: input.claimed.canonicalProjectUrl,
      removeSecretKey: !input.claimed.secretKey,
      secretKey: input.claimed.secretKey,
    });
    removeClaimBreadcrumb(input.cwd);
    if (input.claimed.secretKey) {
      return `Rotated INTH_SECRET_KEY and updated ${input.breadcrumb.envFile}.`;
    }
    return `Updated ${input.breadcrumb.envFile}. Create a new runtime key at ${input.dashboardOrigin}/dashboard/${input.claimed.organizationSlug}/${input.claimed.projectSlug}.`;
  }
  return `Local files changed during claim; left ${input.breadcrumb.envFile} and .inth/claim.json untouched.`;
};

const runAutoClaimIfPresent = async (
  cwd: string,
  organizationId: string,
  organizationLabel: string,
  projectName: string | undefined,
  api: NativeApi,
  dashboardOrigin: string,
  jsonOutput: boolean,
  explicit: boolean,
  allowInteractive: boolean,
  autoConfirm: boolean
): Promise<boolean> => {
  const breadcrumb = readClaimBreadcrumb(cwd);
  if (!breadcrumb) {
    if (explicit) {
      throw new CliError(
        "not_found",
        "No pending sandbox claim found in .inth/claim.json."
      );
    }
    return false;
  }
  const currentUrl = readEffectiveProjectUrl(
    cwd,
    breadcrumb.envFile,
    breadcrumb.frameworkEnvVar
  );
  if (currentUrl && currentUrl !== breadcrumb.projectUrl) {
    if (explicit) {
      throw new CliError(
        "invalid_config",
        `${breadcrumb.envFile} points to ${currentUrl}, which does not match .inth/claim.json (${breadcrumb.projectUrl}). Update or remove .inth/claim.json before claiming.`
      );
    }
    console.error(
      `Skipped claiming .inth/claim.json because ${breadcrumb.envFile} points to a different project URL.`
    );
    return false;
  }
  const confirmed = await confirmInteractiveClaim({
    allowInteractive,
    autoConfirm,
    envFile: breadcrumb.envFile,
    explicit,
    jsonOutput,
    organizationLabel,
    projectName: breadcrumb.projectName,
  });
  if (!confirmed) {
    return false;
  }
  assertLocalCredentialFilesSafe(cwd, breadcrumb.envFile);
  if (!jsonOutput) {
    console.error(
      `Claiming "${terminalText(breadcrumb.projectName)}" into ${organizationLabel}…`
    );
  }
  const requestPayload: ClaimProjectRequestBody = {
    claimToken: breadcrumb.claimToken,
    organizationId,
  };
  if (projectName) {
    requestPayload.projectName = projectName;
  }
  if (breadcrumb.website) {
    requestPayload.website = breadcrumb.website;
  }
  const response = await api.executeAllowError(
    "/v1/projects/claim",
    "POST",
    JSON.stringify(requestPayload),
    organizationId
  );
  if (response.status === 409) {
    return handleClaimConflict({
      claimToken: breadcrumb.claimToken,
      cwd,
      dashboardOrigin,
      envFile: breadcrumb.envFile,
      explicit,
      jsonOutput,
      projectId: breadcrumb.projectId,
      responseBody: response.body,
    });
  }
  if (response.status === 410 && !explicit) {
    const latest = readClaimBreadcrumb(cwd);
    if (latest?.claimToken === breadcrumb.claimToken) {
      removeClaimBreadcrumb(cwd);
    }
    if (!jsonOutput) {
      console.error(
        "Temporary sandbox expired; removed .inth/claim.json. Run `npx inth init` to create a new project."
      );
    }
    return false;
  }
  if (!response.ok) {
    throw await responseError(response);
  }
  const claimed = parseClaimSuccessResponse(response.body);
  const keyNote = finalizeClaimedProjectEnv({
    breadcrumb,
    claimed,
    cwd,
    dashboardOrigin,
  });
  printResult(
    jsonOutput,
    `Claimed project into ${claimed.organizationSlug}/${claimed.projectSlug} (${claimed.canonicalProjectUrl}). ${keyNote}`,
    JSON.stringify({
      canonicalProjectUrl: claimed.canonicalProjectUrl,
      claimed: true,
      envFile: breadcrumb.envFile,
      organizationSlug: claimed.organizationSlug,
      projectId: claimed.projectId,
      projectSlug: claimed.projectSlug,
      secretKeyRotated: Boolean(claimed.secretKey),
    })
  );
  return true;
};

const signInViaBrowser = async (
  options: CliArguments,
  getAuth: () => AuthFlow,
  context: NativeContext,
  allowInteractive: boolean,
  audience: AuthAudience
): Promise<void> => {
  const plan = planBrowserLogin(
    allowInteractive,
    hasInteractiveTty(),
    options.noBrowser,
    audience
  );
  requireInteractiveLogin(plan.allowed, plan.audience, !allowInteractive);
  await getAuth().login(
    {
      show: async (device) => {
        if (!httpsUrl(device.verification_uri_complete)) {
          throw new Error("Invalid browser approval URL.");
        }
        const userCode = device.user_code.replaceAll(/[^\u0020-\u007E]/gu, "");
        console.log(
          signInStartedMessage({
            approvalUrl: device.verification_uri_complete,
            audience: plan.audience,
            timeoutSeconds: Math.min(device.expires_in, plan.timeoutSeconds),
            userCode,
          })
        );
        if (
          plan.openBrowser &&
          openBrowser(device.verification_uri_complete) !== 0
        ) {
          console.error(
            "Could not open the browser. Open the approval link above."
          );
        }
      },
    },
    plan.timeoutSeconds
  );
  await context.selectConnection("browser");
  options.authMode = "browser";
  console.log("Signed in.");
};

const loadOrganizationsForClaim = async (
  options: CliArguments,
  key: string | undefined,
  getAuth: () => AuthFlow,
  api: NativeApi,
  context: NativeContext,
  allowInteractive: boolean,
  audience: AuthAudience
): Promise<Organization[]> => {
  try {
    return await api.organizations();
  } catch (error) {
    const isAuthError =
      (error instanceof CliError &&
        (error.code === "authentication_required" ||
          error.code === "authentication_expired")) ||
      (error instanceof HttpError && error.status === 401);
    if (isAuthError && !key) {
      await signInViaBrowser(
        options,
        getAuth,
        context,
        allowInteractive,
        audience
      );
      return await api.organizations();
    }
    throw error;
  }
};

const runClaimCommand = async (
  options: CliArguments,
  key: string | undefined,
  getAuth: () => AuthFlow,
  api: NativeApi,
  context: NativeContext,
  allowInteractive: boolean,
  apiOrigin: string,
  dashboardOrigin: string,
  audience: AuthAudience
): Promise<void> => {
  if (options.argument === "status") {
    const breadcrumb = readClaimBreadcrumb(process.cwd());
    if (!breadcrumb) {
      throw new CliError(
        "not_found",
        "No pending sandbox claim found in .inth/claim.json."
      );
    }
    const status = await fetchClaimStatus(apiOrigin, breadcrumb.claimToken);
    printResult(
      options.json,
      `Project ${status.projectSlug ?? breadcrumb.projectSlug} (${formatClaimStatusLabel(status.status)}) · expires ${formatExpirySummary(status.expiresAt)}`,
      JSON.stringify(status)
    );
    return;
  }
  if (!readClaimBreadcrumb(process.cwd())) {
    throw new CliError(
      "not_found",
      "No pending sandbox claim found in .inth/claim.json."
    );
  }
  let organizations = await loadOrganizationsForClaim(
    options,
    key,
    getAuth,
    api,
    context,
    allowInteractive,
    audience
  );
  if (organizations.length === 0 && !options.organization) {
    const createdOrg = await createFirstOrganizationIfInteractive(
      api,
      allowInteractive,
      options.json,
      controller.signal
    );
    if (createdOrg) {
      organizations = [createdOrg];
    } else {
      throw new CliError(
        "usage_error",
        "Create an organization first with npx inth org create --name <name> --slug <slug>, then re-run npx inth claim."
      );
    }
  }
  const selected = await chooseOrganization(
    organizations,
    options.organization,
    await context.defaultOrganization(),
    nativeUI(controller.signal, allowInteractive)
  );
  const organizationLabel = organizationReference(organizations, selected);
  await runAutoClaimIfPresent(
    process.cwd(),
    selected,
    organizationLabel,
    options.name,
    api,
    dashboardOrigin,
    options.json,
    true,
    allowInteractive,
    options.values.some((entry) => entry.name === "yes")
  );
};

const runLogin = async (
  options: CliArguments,
  key: string | undefined,
  getAuth: () => AuthFlow,
  api: NativeApi,
  context: NativeContext,
  allowInteractive: boolean,
  dashboardOrigin: string,
  audience: AuthAudience
): Promise<void> => {
  if (key) {
    printResult(
      options.json,
      "Using the supplied organization API key. No browser sign-in needed.",
      JSON.stringify({ credentialSource: "api_key", validated: false })
    );
  } else {
    await signInViaBrowser(
      options,
      getAuth,
      context,
      allowInteractive,
      audience
    );
    let organizations = await api.organizations();
    if (organizations.length === 0 && !options.organization) {
      const createdOrg = await createFirstOrganizationIfInteractive(
        api,
        allowInteractive,
        options.json,
        controller.signal
      );
      if (createdOrg) {
        organizations = [createdOrg];
      } else {
        const hasClaim = Boolean(readClaimBreadcrumb(process.cwd()));
        console.log(
          hasClaim
            ? "Create your first organization with npx inth org create --name <name> --slug <slug>, then run npx inth claim to claim your sandbox project."
            : "Create your first organization with npx inth org create --name <name> --slug <slug>."
        );
        return;
      }
    }
    const ui = nativeUI(controller.signal, allowInteractive);
    const currentDefault = await context.defaultOrganization();
    if (
      organizations.length > 1 &&
      !options.organization &&
      (!currentDefault ||
        !organizations.some((org) => org.id === currentDefault)) &&
      !ui.interactive
    ) {
      const hasClaim = Boolean(readClaimBreadcrumb(process.cwd()));
      console.log(
        hasClaim
          ? "Choose a default organization with inth switch <organization-id>, then run npx inth claim --yes to claim your sandbox project."
          : "Choose a default organization with inth switch <organization-id>."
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
    const organizationLabel = organizationReference(organizations, selected);
    let claimed = false;
    try {
      claimed = await runAutoClaimIfPresent(
        process.cwd(),
        selected,
        organizationLabel,
        options.name,
        api,
        dashboardOrigin,
        options.json,
        false,
        allowInteractive,
        options.values.some((entry) => entry.name === "yes")
      );
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      console.error(
        `Signed in, but could not auto-claim sandbox: ${reason} Run "npx inth claim" to retry.`
      );
    }
    if (!claimed) {
      printResult(
        options.json,
        `Default organization: ${organizationLabel}`,
        JSON.stringify({ organizationId: selected, scope: "user" })
      );
    }
  }
};

const runAuth = async (
  options: CliArguments,
  key: string | undefined,
  getAuth: () => AuthFlow,
  getStore: () => NativeStore,
  context: NativeContext,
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
  } else if (options.argument === "refresh") {
    await getAuth().refresh();
    printResult(
      options.json,
      "Refreshed the saved sign-in.",
      JSON.stringify({ credentialSource: "browser", refreshed: true })
    );
  } else {
    const store = getStore();
    const saved = await store.read();
    if (saved === null) {
      throw new CliError(
        "authentication_required",
        notSignedInMessage(audience)
      );
    }
    const selected = await context.resolve(options.organization);
    printResult(
      options.json,
      `Saved browser sign-in. Access token expires ${new Date(saved.expires_at).toISOString()}.\nSession validity will be checked on the next API request.${selected ? `\nOrganization: ${selected}` : ""}`,
      JSON.stringify({
        credentialPresent: true,
        credentialSource: "browser",
        expiresAt: saved.expires_at,
        organizationId: selected ?? null,
        validated: false,
      })
    );
  }
};

const runTelemetry = (options: CliArguments): void => {
  const telemetry = new NativeTelemetry(
    nativeStateDirectory(),
    telemetryDisabled(process.env.INTH_TELEMETRY_DISABLED, process.env.CI)
  );
  if (options.argument !== "status") {
    telemetry.setEnabled(options.argument === "enable");
  }
  const enabled = telemetry.enabled();
  let message = "Usage telemetry is disabled in development builds.";
  if (productionBuild() === 1) {
    message = enabled
      ? "Usage telemetry is enabled. To opt out, run `inth telemetry disable`."
      : "Usage telemetry is disabled. To enable it, run `inth telemetry enable`. INTH_TELEMETRY_DISABLED and CI override the saved preference.";
  }
  printResult(options.json, message, JSON.stringify({ enabled }));
};

// Commands that need neither API access nor saved credentials.
const runLocalCommand = async (options: CliArguments): Promise<boolean> => {
  if (options.command === "telemetry") {
    runTelemetry(options);
    return true;
  }
  if (options.command === "update") {
    await runUpdate(options, nativeStateDirectory(), controller.signal);
    return true;
  }
  // Codemods only rewrite files in the app, so they run before any sign-in or
  // project lookup.
  if (options.c15tCodemods) {
    diagnosticStep("c15t_codemods");
    const data = await runCodemods(
      options.c15tCodemods,
      process.cwd(),
      options.json
    );
    printResult(options.json, "", JSON.stringify(data));
    return true;
  }
  // Mobile setup only writes files in the app, so it needs no sign-in either.
  if (options.mobile) {
    diagnosticStep("mobile_setup");
    const result = runMobileSetup(options.mobile, process.cwd());
    printResult(
      options.json,
      mobileSetupMessage(result),
      JSON.stringify(result)
    );
    return true;
  }
  if (options.document) {
    diagnosticStep("document_hash");
    const result = await hashDocument(options.document.path, controller.signal);
    printResult(options.json, result.hash, JSON.stringify(result));
    return true;
  }
  return false;
};

const runResource = async (
  options: CliArguments,
  api: NativeApi,
  context: NativeContext,
  apiOrigin: string
): Promise<void> => {
  const request =
    options.command === "api"
      ? rawApiRequest(options)
      : buildResourceRequest(options);
  const retry = chatRetryDiagnostic(options);
  if (retry) {
    console.error(retry);
  }
  const spec = resourceCommand(options);
  if (spec?.writeSchema) {
    const result = await runV2Write(
      options,
      request,
      {
        execute: async (
          path,
          method,
          body,
          organization,
          accept,
          once,
          observeDispatch
        ) =>
          apiOutput(
            await api.execute(
              path,
              method,
              body,
              organization,
              accept,
              once,
              observeDispatch
            )
          ),
        putImage: async (
          path,
          bytes,
          mediaType,
          organization,
          observeDispatch
        ) =>
          apiOutput(
            await api.putImage(
              path,
              bytes,
              mediaType,
              organization,
              observeDispatch
            )
          ),
      },
      (organization) => context.resolve(organization),
      (message) =>
        nativeUI(
          controller.signal,
          !options.json && !options.nonInteractive,
          message,
          false,
          "Action cancelled."
        )
    );
    const human = result.split("\n").map(terminalText).join("\n");
    printResult(options.json, human, result || "null");
    return;
  }
  if (spec?.upload) {
    const result = await runResourceUpload(
      options,
      {
        execute: async (path, method, body, organization) =>
          apiOutput(await api.execute(path, method, body, organization)),
        uploadChat: (body, organization) => api.uploadChat(body, organization),
      },
      () => context.resolve(options.organization),
      controller.signal,
      apiOrigin
    );
    printResult(options.json, result, result);
    return;
  }
  const organization = request.scoped
    ? await context.resolve(options.organization)
    : undefined;
  const binaryType =
    spec?.download ??
    (options.command === "api" && optionValue(options, "output") !== undefined
      ? "*/*"
      : undefined);
  if (binaryType) {
    const saved = await saveResourceDownload(
      options,
      await api.download(request.path, organization, binaryType),
      controller.signal
    );
    printResult(
      options.json,
      options.command === "api"
        ? saved
        : `Saved download to ${terminalText(optionValue(options, "output") ?? "")}.`,
      saved
    );
    return;
  }
  const response = await api.execute(
    request.path,
    request.method,
    request.body,
    organization,
    spec?.accept
  );
  const output = apiOutput(response);
  diagnosticStep("resource_format");
  const message =
    options.json || options.command === "api"
      ? output
      : formatNativeResource(options, response, {
          color: colorEnabled(Boolean(process.stdout.isTTY)),
          columns: outputColumns(),
        });
  printResult(options.json, message, output || "null");
};

const promptsAllowed = (options: CliArguments): boolean =>
  !options.json && !options.nonInteractive;

const runOrganizationCreate = async (
  options: CliArguments,
  api: NativeApi
): Promise<void> => {
  const created = await api.createOrganization({
    name: options.name ?? "",
    slug: options.slug ?? "",
  });
  printResult(
    options.json,
    createdOrganizationMessage(created.data),
    JSON.stringify(created)
  );
};
// Commands with their own API workflow rather than one resource request.
const runApiCommand = async (
  options: CliArguments,
  api: NativeApi,
  context: NativeContext,
  allowInteractive: boolean,
  apiOrigin: string
): Promise<boolean> => {
  if (options.command === "c15t" || options.command === "init") {
    await runSetup(
      options,
      api,
      context,
      controller.signal,
      allowInteractive,
      apiOrigin
    );
    return true;
  }
  if (options.command === "org" && options.argument === "create") {
    await runOrganizationCreate(options, api);
    return true;
  }
  return false;
};
const run = async (options: CliArguments): Promise<void> => {
  diagnosticStep("command_setup");
  if (options.version || options.help || !options.command) {
    printHelp(
      options.json,
      options.version,
      options.command,
      options.argument,
      outputColumns()
    );
    return;
  }
  if (await runLocalCommand(options)) {
    return;
  }
  const environment = agentEnvironment(
    process.env.INTH_DEV_API_ORIGIN,
    process.env.INTH_DEV_DASHBOARD_ORIGIN,
    options.authMode ?? "agent"
  );
  if (options.command === "mcp") {
    diagnosticStep("mcp_command");
    await runMcp(options, controller.signal);
    return;
  }
  const allowInteractive = promptsAllowed(options);
  const key = apiKey(options.token, process.env.INTH_TOKEN);
  requireChatPerson(options, key);
  requireAccessPerson(options, key);
  await prepareResourceInput(options, controller.signal);
  validateDownloadOutput(options);
  await approveResource(
    options,
    nativeUI(
      controller.signal,
      allowInteractive,
      approvalMessage(options),
      false,
      "Action cancelled."
    )
  );
  const directory = agentStateDirectory(nativeStateDirectory(), environment);
  const context = new NativeContext(directory, process.cwd());
  await selectCommandConnection(
    options,
    key,
    () => context.selectedConnection(),
    environment
  );
  const http = nativeHttp(
    controller.signal,
    nativeClock(controller.signal),
    options.command !== "feedback"
  );
  const getStore = (): NativeStore => {
    mkdirSync(dirname(directory), { recursive: true });
    if (prepareDirectory(directory) !== 0) {
      throw new Error("Cannot create a private credential directory.");
    }
    return new NativeStore(
      new NativeKeychain("com.inth.cli", "oauth"),
      join(directory, "credentials.lock"),
      () => controller.signal.throwIfAborted(),
      observeCredential
    );
  };
  const audience = authAudience();
  const getAuth = (): AuthFlow =>
    new AuthFlow(http, getStore().adapter(), audience);
  const getAgent = (): AgentAuth => {
    getStore();
    const entry = new NativeKeychain("com.inth.cli", environment.account);
    const lock = new NativeStore(entry, join(directory, "agent.lock"), () =>
      controller.signal.throwIfAborted()
    );
    return new AgentAuth(
      nativeHttp(controller.signal, http.clock, false),
      {
        clear: async () => entry.clear(),
        exclusive: (work, deadline) => lock.exclusive(work, deadline),
        read: async () => entry.read(),
        write: async (value) => entry.write(value),
      },
      environment
    );
  };
  const getSelectedAuth = (): AccessTokenProvider => {
    if (options.authMode === "agent") {
      const agent = getAgent();
      return {
        accessToken: (rejected, force) => agent.accessToken(rejected, force),
        userInfoEndpoint: () => agent.userInfoEndpoint(),
      };
    }
    return getAuth().tokenProvider();
  };
  const api = new NativeApi(
    http,
    getSelectedAuth,
    key,
    observeIdentity,
    environment.apiOrigin
  );
  if (
    await runAgentCommand(
      options,
      async () => getAgent(),
      () => context.selectConnection("agent"),
      () => context.selectedConnection(),
      audience
    )
  ) {
    return;
  }
  if (
    await runApiCommand(
      options,
      api,
      context,
      allowInteractive,
      environment.apiOrigin
    )
  ) {
    return;
  }
  if (options.command === "claim") {
    await runClaimCommand(
      options,
      key,
      getAuth,
      api,
      context,
      allowInteractive,
      environment.apiOrigin,
      environment.dashboardOrigin,
      audience
    );
    return;
  }
  if (options.command === "login") {
    await runLogin(
      options,
      key,
      getAuth,
      api,
      context,
      allowInteractive,
      environment.dashboardOrigin,
      audience
    );
  } else if (options.command === "logout") {
    await getAuth().logout();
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
  } else if (options.command === "auth") {
    await runAuth(options, key, getAuth, getStore, context, audience);
  } else if (options.command === "whoami") {
    const identity = await api.getMe(true);
    printResult(
      options.json,
      options.json
        ? ""
        : identitySummary(identity.data, {
            authMode: options.authMode,
            color: colorEnabled(Boolean(process.stdout.isTTY)),
            columns: outputColumns(),
            profile: identity.profile,
            selectedOrganization: await context.resolve(options.organization),
          }),
      JSON.stringify(identity)
    );
  } else if (options.command === "api" || resourceCommand(options)) {
    await runResource(options, api, context, environment.apiOrigin);
  } else {
    const organizations = await api.organizations();
    const selected = await chooseOrganization(
      organizations,
      options.argument || options.organization,
      undefined,
      nativeUI(controller.signal, allowInteractive)
    );
    if (options.command === "switch") {
      await context.select(selected);
      printResult(
        options.json,
        `Default organization: ${organizationReference(organizations, selected)}`,
        JSON.stringify({ organizationId: selected, scope: "user" })
      );
    } else {
      await context.link(selected);
      printResult(
        options.json,
        "Organization saved in .inth/project.json.",
        JSON.stringify({ organizationId: selected, scope: "project" })
      );
    }
  }
};

let exitCode = 0;
let errorCode = "";
let installationId = "";
let method: InstallMethod | null = null;
let options: CliArguments | undefined;
let updateNotifier: UpdateNotifier | undefined;
const started = Date.now();
const localApiConfigured = Boolean(
  process.env.INTH_DEV_API_ORIGIN || process.env.INTH_DEV_DASHBOARD_ORIGIN
);
try {
  startErrorDiagnostics();
  diagnosticStep("argument_parse");
  options = parseArguments(process.argv.slice(2));
  if (
    telemetryCommand(options) &&
    !localApiConfigured &&
    !telemetryDisabled(process.env.INTH_TELEMETRY_DISABLED, process.env.CI)
  ) {
    // Telemetry state must never prevent a command from running.
    try {
      const telemetry = new NativeTelemetry(nativeStateDirectory(), false);
      installationId = telemetry.installationId();
      if (
        installationId &&
        promptsAllowed(options) &&
        process.stdin.isTTY &&
        process.stderr.isTTY
      ) {
        const notice = telemetry.notice(
          outputColumns(),
          colorEnabled(Boolean(process.stderr.isTTY))
        );
        if (notice) {
          console.error(notice);
        }
      }
    } catch {
      installationId = "";
    }
  }
  // Update state must never prevent a command from running.
  try {
    method = currentInstallMethod();
    if (
      options.command &&
      options.command !== "update" &&
      !options.help &&
      !options.version &&
      promptsAllowed(options) &&
      process.stdin.isTTY &&
      process.stderr.isTTY &&
      updateNoticeMethod(method) &&
      !updateChecksDisabled(
        process.env.INTH_UPDATE_CHECK_DISABLED,
        process.env.NO_UPDATE_NOTIFIER,
        process.env.CI
      )
    ) {
      updateNotifier = new UpdateNotifier(nativeStateDirectory(), method);
      updateNotifier.start();
    }
  } catch {
    updateNotifier = undefined;
  }
  if (options.command === "skills" && !options.help && !options.version) {
    diagnosticStep("skills_command");
    exitCode = await runSkills(
      options,
      controller.signal,
      nativeUI(
        controller.signal,
        promptsAllowed(options),
        "Choose an Inth skill",
        false,
        "Skills selection"
      )
    );
    if (exitCode !== 0) {
      errorCode = [130, 143].includes(exitCode)
        ? "cancelled"
        : "command_failed";
    }
  } else if (options.c15tCodemods && options.help) {
    printResult(
      options.json,
      c15tCodemodsHelp(),
      JSON.stringify({
        commandDefinitions: helpCommands("c15t", "codemods").filter(
          (entry) => entry.action === "codemods"
        ),
        help: c15tCodemodsHelp(),
      })
    );
  } else if (options.command === "init" && options.help) {
    printResult(
      options.json,
      initHelp(),
      JSON.stringify({
        commandDefinitions: helpCommands("init"),
        help: initHelp(),
      })
    );
  } else if (options.command === "c15t" && options.help) {
    printResult(
      options.json,
      c15tHelp(),
      JSON.stringify({
        commandDefinitions: helpCommands("c15t"),
        help: c15tHelp(),
      })
    );
  } else {
    await run(options);
  }
} catch (error) {
  const failure = sandboxError(
    error instanceof Error ? error : new Error("Command failed."),
    agentSandbox(
      process.env.CURSOR_SANDBOX,
      process.env.CODEX_SANDBOX,
      process.env.CODEX_SANDBOX_NETWORK_DISABLED
    ),
    nativeStateDirectory()
  );
  errorCode = controller.signal.aborted ? "cancelled" : telemetryError(failure);
  exitCode = reportError(
    process.argv.includes("--json"),
    failure,
    controller.signal.aborted
  );
  // SDK initialization and transmission happen only on the unexpected-error path.
  try {
    if (!localApiConfigured) {
      await reportUnexpectedError(
        failure,
        controller.signal.aborted,
        options,
        nativeStateDirectory(),
        options?.token || process.env.INTH_TOKEN ? "" : knownTelemetryUser
      );
    }
  } catch {
    // Preserve the original output and exit status even if state resolution fails.
  }
}
// Cancellation exits without waiting for a pending check.
if (updateNotifier && !controller.signal.aborted) {
  try {
    const notice = await updateNotifier.finish(
      outputColumns(),
      colorEnabled(Boolean(process.stderr.isTTY))
    );
    if (notice) {
      console.error(`\n${notice}`);
    }
  } catch {
    // The notice is optional and must not change the command's result.
  }
}
if (options && installationId) {
  const duration = Date.now() - started;
  const interactive =
    promptsAllowed(options) &&
    Boolean(process.stdin.isTTY && process.stdout.isTTY);
  const telemetry = new NativeTelemetry(nativeStateDirectory(), false);
  if (options.command === "logout" || errorCode === "authentication_required") {
    observeCredential("");
    telemetry.clearIdentity();
  }
  const userId =
    options.token || process.env.INTH_TOKEN
      ? ""
      : await telemetry.userId(telemetryToken, knownTelemetryUser);
  await telemetry.send(
    telemetryPayload(
      options,
      installationId,
      duration,
      errorCode,
      interactive,
      userId,
      method
    )
  );
}
if (exitCode !== 0) {
  process.exit(exitCode);
}
process.exit();
