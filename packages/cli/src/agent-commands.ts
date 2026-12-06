import type { AgentAuth } from "./agent-auth.ts";
import type { CliArguments } from "./arguments.ts";
import type { AuthAudience } from "./auth-context.ts";
import { CAPABILITIES } from "./auth-types.ts";
import { CliError } from "./cli-error.ts";
import { printResult, requireInteractiveLogin } from "./output.ts";

export const requestedAgentScopes = (value?: string): string[] => {
  const scopes = (value ?? "organizations.read")
    .split(",")
    .map((scope) => scope.trim());
  if (scopes.some((scope) => !CAPABILITIES.includes(scope))) {
    throw new CliError(
      "usage_error",
      `Choose comma-separated scopes from: ${CAPABILITIES.join(", ")}.`
    );
  }
  return [...new Set(scopes)];
};

const savedAgentSelected = async (
  read: () => Promise<string | undefined>
): Promise<boolean> => {
  try {
    return (await read()) === "agent";
  } catch {
    // Selection is advisory here. Explicit --auth agent works even if it is unreadable.
    return false;
  }
};

const guardAgentSignInInCi = (
  options: CliArguments,
  audience?: AuthAudience
): void => {
  if (
    audience?.kind === "ci" &&
    options.command === "auth" &&
    ["start", "complete", "retry"].includes(options.argument)
  ) {
    requireInteractiveLogin(false, audience);
  }
};

// Runs auth.md account commands when the agent connection is selected.
// Returns false, without constructing the agent, for every other command.
export const runAgentCommand = async (
  options: CliArguments,
  getAgent: () => Promise<AgentAuth>,
  selectConnection: () => Promise<void>,
  selectedConnection: () => Promise<string | undefined> = () =>
    Promise.resolve(""),
  audience?: AuthAudience
): Promise<boolean> => {
  if (
    options.authMode !== "agent" ||
    !["auth", "logout"].includes(options.command)
  ) {
    return false;
  }
  guardAgentSignInInCi(options, audience);
  const auth = await getAgent();
  if (options.command === "logout") {
    await auth.logout();
    printResult(
      options.json,
      "Auth.md credentials removed and the saved access token revoked.",
      JSON.stringify({ credentialSource: "auth.md", signedOut: true })
    );
    return true;
  }
  let output = "";
  if (options.argument === "start") {
    output = await auth.start(
      options.values.find((entry) => entry.name === "email")?.value ?? "",
      requestedAgentScopes(
        options.values.find((entry) => entry.name === "scopes")?.value
      )
    );
  } else if (options.argument === "complete") {
    output = options.values.some((entry) => entry.name === "wait")
      ? await auth.waitForApproval(
          Number(
            options.values.find((entry) => entry.name === "timeout")?.value ??
              "600"
          ) * 1000
        )
      : await auth.complete();
    // SAFETY: Auth status is produced by AgentAuth, never by an API response.
    const status = JSON.parse(output) as { status: string };
    if (status.status === "authenticated") {
      await selectConnection();
    }
  } else if (options.argument === "retry") {
    output = await auth.retry();
  } else if (options.argument === "organizations") {
    output = await auth.organizations();
  } else {
    if (options.argument === "refresh") {
      await auth.accessToken(undefined, true);
    }
    output = await auth.status(await savedAgentSelected(selectedConnection));
  }
  // Only the sanitized status or organization response reaches stdout.
  printResult(
    options.json,
    JSON.stringify(JSON.parse(output), null, 2),
    output
  );
  return true;
};
