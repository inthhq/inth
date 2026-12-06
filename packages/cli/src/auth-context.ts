export const AUTH_TIMEOUT_MINUTES = 10;

// Agent harnesses kill long-running commands (Claude Code's Bash tool defaults
// to 120 seconds). Bound unattended browser sign-ins so the CLI finishes signed
// out with next steps before the harness terminates it.
export const UNATTENDED_SIGN_IN_SECONDS = 90;

export const DASHBOARD_URL = "https://inth.com/dashboard";

export interface AuthEnv {
  AI_AGENT?: string;
  AMP_CURRENT_THREAD_ID?: string;
  ANTIGRAVITY_AGENT?: string;
  BROWSER?: string;
  CI?: string;
  CLAUDECODE?: string;
  CLAUDE_CODE_CHILD_SESSION?: string;
  CLINE_ACTIVE?: string;
  CLOUD_SHELL?: string;
  CODEX_CI?: string;
  CODEX_SESSION_ID?: string;
  CODEX_THREAD_ID?: string;
  CODESPACES?: string;
  COPILOT_CLI?: string;
  CURSOR_AGENT?: string;
  DAYTONA_WORKSPACE_ID?: string;
  DISPLAY?: string;
  E2B_SANDBOX?: string;
  GEMINI_CLI?: string;
  KILO?: string;
  MODAL_ENVIRONMENT?: string;
  OPENCLAW_SHELL?: string;
  OPENCODE?: string;
  QWEN_CODE?: string;
  SSH_CLIENT?: string;
  SSH_CONNECTION?: string;
  SSH_TTY?: string;
  VERCEL_SANDBOX?: string;
  WAYLAND_DISPLAY?: string;
  WSL_DISTRO_NAME?: string;
}

export type RemoteSession = "ssh" | "cloud-sandbox" | "no-display";

export type AuthAudience =
  | { kind: "ci" }
  | { kind: "remote"; session: RemoteSession; agent: boolean }
  | { kind: "agent" }
  | { kind: "non-interactive" }
  | { kind: "terminal" };

export interface LoginPlan {
  allowed: boolean;
  audience: AuthAudience;
  openBrowser: boolean;
  timeoutSeconds: number;
}

export interface SignInStartedInput {
  approvalUrl: string;
  audience: AuthAudience;
  timeoutSeconds: number;
  userCode: string;
}

const AI_AGENT_NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/u;
const NO_CHAT = "Never paste a key into chat.";

const isNonEmpty = (value?: string): boolean => Boolean(value?.trim());

export const currentAuthEnv = (): AuthEnv => ({
  AI_AGENT: process.env.AI_AGENT,
  AMP_CURRENT_THREAD_ID: process.env.AMP_CURRENT_THREAD_ID,
  ANTIGRAVITY_AGENT: process.env.ANTIGRAVITY_AGENT,
  BROWSER: process.env.BROWSER,
  CI: process.env.CI,
  CLAUDECODE: process.env.CLAUDECODE,
  CLAUDE_CODE_CHILD_SESSION: process.env.CLAUDE_CODE_CHILD_SESSION,
  CLINE_ACTIVE: process.env.CLINE_ACTIVE,
  CLOUD_SHELL: process.env.CLOUD_SHELL,
  CODESPACES: process.env.CODESPACES,
  CODEX_CI: process.env.CODEX_CI,
  CODEX_SESSION_ID: process.env.CODEX_SESSION_ID,
  CODEX_THREAD_ID: process.env.CODEX_THREAD_ID,
  COPILOT_CLI: process.env.COPILOT_CLI,
  CURSOR_AGENT: process.env.CURSOR_AGENT,
  DAYTONA_WORKSPACE_ID: process.env.DAYTONA_WORKSPACE_ID,
  DISPLAY: process.env.DISPLAY,
  E2B_SANDBOX: process.env.E2B_SANDBOX,
  GEMINI_CLI: process.env.GEMINI_CLI,
  KILO: process.env.KILO,
  MODAL_ENVIRONMENT: process.env.MODAL_ENVIRONMENT,
  OPENCLAW_SHELL: process.env.OPENCLAW_SHELL,
  OPENCODE: process.env.OPENCODE,
  QWEN_CODE: process.env.QWEN_CODE,
  SSH_CLIENT: process.env.SSH_CLIENT,
  SSH_CONNECTION: process.env.SSH_CONNECTION,
  SSH_TTY: process.env.SSH_TTY,
  VERCEL_SANDBOX: process.env.VERCEL_SANDBOX,
  WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY,
  WSL_DISTRO_NAME: process.env.WSL_DISTRO_NAME,
});

export const hasTerminal = (): boolean =>
  Boolean(process.stdin.isTTY || process.stdout.isTTY || process.stderr.isTTY);

export const hasInteractiveTty = (): boolean =>
  Boolean(process.stdin.isTTY && process.stdout.isTTY);

export const isCi = (env: AuthEnv = currentAuthEnv()): boolean => {
  const value = env.CI?.trim().toLowerCase();
  return Boolean(value && value !== "0" && value !== "false");
};

const cliAgentMarkers = (env: AuthEnv): [string, boolean][] => [
  [
    "claude-code",
    env.CLAUDE_CODE_CHILD_SESSION === "1" || env.CLAUDECODE === "1",
  ],
  [
    "codex",
    env.CODEX_CI === "1" &&
      (isNonEmpty(env.CODEX_THREAD_ID) || isNonEmpty(env.CODEX_SESSION_ID)),
  ],
  ["cursor", env.CURSOR_AGENT === "1"],
  ["opencode", env.OPENCODE === "1" && env.KILO !== "1"],
  ["kilo", env.KILO === "1"],
  ["gemini-cli", env.GEMINI_CLI === "1"],
  ["qwen-code", env.QWEN_CODE === "1"],
  ["github-copilot-cli", env.COPILOT_CLI === "1"],
  ["antigravity", isNonEmpty(env.ANTIGRAVITY_AGENT)],
  ["amp", isNonEmpty(env.AMP_CURRENT_THREAD_ID)],
  ["cline", env.CLINE_ACTIVE === "true"],
  ["openclaw", env.OPENCLAW_SHELL === "exec"],
];

const declaredAiAgent = (env: AuthEnv): string | undefined => {
  const declared = env.AI_AGENT?.trim().toLowerCase();
  return declared && AI_AGENT_NAME.test(declared) ? declared : undefined;
};

export const getCliAgent = (
  env: AuthEnv = currentAuthEnv()
): string | undefined => {
  const active: string[] = [];
  for (const [name, present] of cliAgentMarkers(env)) {
    if (present) {
      active.push(name);
    }
  }
  if (active.length > 0) {
    return active.length === 1 ? active[0] : undefined;
  }
  return declaredAiAgent(env);
};

// Nested agent shells can inherit markers from an outer harness (for example,
// Claude Code inside Cursor). Detect presence separately from single-agent
// attribution so nested agents still get agent auth guidance.
export const hasCliAgent = (env: AuthEnv = currentAuthEnv()): boolean =>
  cliAgentMarkers(env).some(([, present]) => present) ||
  declaredAiAgent(env) !== undefined;

// Cloud sandboxes should receive sandbox-secret API key guidance rather than
// being treated as local desktop machines, even when an editor sets BROWSER.
const isCloudSandbox = (env: AuthEnv): boolean =>
  isNonEmpty(env.E2B_SANDBOX) ||
  isNonEmpty(env.DAYTONA_WORKSPACE_ID) ||
  isNonEmpty(env.MODAL_ENVIRONMENT) ||
  isNonEmpty(env.VERCEL_SANDBOX) ||
  isNonEmpty(env.CODESPACES) ||
  isNonEmpty(env.CLOUD_SHELL);

/**
 * Detect when a local browser is unavailable on this host.
 * `BROWSER` is set by editors that bridge a remote host to the user's browser
 * (VS Code and Cursor Remote-SSH, devcontainers).
 */
export const remoteSession = (
  env: AuthEnv = currentAuthEnv(),
  platform: string = process.platform
): RemoteSession | undefined => {
  if (isCloudSandbox(env)) {
    return "cloud-sandbox";
  }
  if (isNonEmpty(env.BROWSER)) {
    return undefined;
  }
  if (
    isNonEmpty(env.SSH_CONNECTION) ||
    isNonEmpty(env.SSH_CLIENT) ||
    isNonEmpty(env.SSH_TTY)
  ) {
    return "ssh";
  }
  // WSL opens the Windows browser.
  if (
    platform === "linux" &&
    !isNonEmpty(env.DISPLAY) &&
    !isNonEmpty(env.WAYLAND_DISPLAY) &&
    !isNonEmpty(env.WSL_DISTRO_NAME)
  ) {
    return "no-display";
  }
  return undefined;
};

export const authAudience = (
  env: AuthEnv = currentAuthEnv(),
  terminal = hasTerminal(),
  platform: string = process.platform
): AuthAudience => {
  if (isCi(env)) {
    return { kind: "ci" };
  }
  const detectedAgent = hasCliAgent(env);
  const session = remoteSession(env, platform);
  if (session !== undefined) {
    return { agent: detectedAgent || !terminal, kind: "remote", session };
  }
  if (detectedAgent) {
    return { kind: "agent" };
  }
  if (!terminal) {
    return { kind: "non-interactive" };
  }
  return { kind: "terminal" };
};

export const formatWait = (seconds: number): string => {
  if (seconds % 60 === 0) {
    const minutes = seconds / 60;
    return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  }
  return `${seconds} ${seconds === 1 ? "second" : "seconds"}`;
};

const sessionSentence = (session: RemoteSession): string => {
  if (session === "ssh") {
    return "This is an SSH session.";
  }
  if (session === "cloud-sandbox") {
    return "This is a cloud sandbox.";
  }
  return "This Linux session has no display.";
};

const apiKeyAlternative = (audience: AuthAudience): string => {
  if (audience.kind === "ci") {
    return `Set INTH_TOKEN to an organization API key from ${DASHBOARD_URL}.`;
  }
  if (audience.kind === "agent") {
    return `the user creates an organization API key at ${DASHBOARD_URL}, then sets INTH_TOKEN where this command runs. ${NO_CHAT}`;
  }
  if (audience.kind === "remote") {
    const destination =
      audience.session === "cloud-sandbox"
        ? "set INTH_TOKEN as a sandbox secret"
        : "set INTH_TOKEN in this environment (or as a secret in a cloud sandbox)";
    return `create an organization API key in any browser at ${DASHBOARD_URL}, then ${destination}.${audience.agent ? ` ${NO_CHAT}` : ""}`;
  }
  return `create an organization API key at ${DASHBOARD_URL}, then set INTH_TOKEN.`;
};

export const signInGuidance = (audience: AuthAudience): string => {
  if (audience.kind === "ci") {
    return apiKeyAlternative(audience);
  }
  if (audience.kind === "agent") {
    return [
      `Sign in with a browser on this machine: \`inth login\` prints an approval URL and waits up to ${formatWait(UNATTENDED_SIGN_IN_SECONDS)}. Keep it running and give the user the URL, or use \`inth login --email <email> --json\`.`,
      `Or use an API key: ${apiKeyAlternative(audience)}`,
    ].join("\n");
  }
  if (audience.kind === "remote") {
    const lines = [
      `${sessionSentence(audience.session)} Use an API key: ${apiKeyAlternative(audience)}`,
    ];
    if (audience.session === "ssh") {
      lines.push(
        "Or run `inth login --no-browser` in an interactive terminal and open the approval URL on another device (requires an unlocked credential store on this host)."
      );
    } else if (audience.session === "no-display") {
      lines.push(
        "Or run `inth login --no-browser` in an interactive terminal and open the approval URL on another device (requires an unlocked Secret Service keyring on this host)."
      );
    }
    return lines.join("\n");
  }
  if (audience.kind === "non-interactive") {
    return [
      "Sign in from an interactive terminal: `inth login` (or for agents, `inth login --email <email> --json`).",
      `Or use an API key: ${apiKeyAlternative(audience)}`,
    ].join("\n");
  }
  return [
    "Sign in with a browser: `inth login`",
    `Or use an API key: ${apiKeyAlternative(audience)}`,
  ].join("\n");
};

export const planBrowserLogin = (
  allowInteractive: boolean,
  interactiveTty: boolean,
  noBrowser: boolean,
  audience: AuthAudience = authAudience()
): LoginPlan => {
  if (
    !allowInteractive ||
    audience.kind === "ci" ||
    audience.kind === "non-interactive"
  ) {
    return {
      allowed: false,
      audience,
      openBrowser: false,
      timeoutSeconds: AUTH_TIMEOUT_MINUTES * 60,
    };
  }
  if (audience.kind === "remote") {
    return {
      allowed:
        interactiveTty &&
        audience.session !== "cloud-sandbox" &&
        !audience.agent,
      audience,
      openBrowser: false,
      timeoutSeconds: AUTH_TIMEOUT_MINUTES * 60,
    };
  }
  if (audience.kind === "agent") {
    return {
      allowed: true,
      audience,
      openBrowser: !noBrowser,
      timeoutSeconds: UNATTENDED_SIGN_IN_SECONDS,
    };
  }
  return {
    allowed: interactiveTty,
    audience,
    openBrowser: !noBrowser,
    timeoutSeconds: AUTH_TIMEOUT_MINUTES * 60,
  };
};

export const signInStartedMessage = (input: SignInStartedInput): string => {
  const { audience } = input;
  const waiting = `Waiting up to ${formatWait(input.timeoutSeconds)}.`;
  if (audience.kind === "remote") {
    const storeNote =
      audience.session === "no-display"
        ? "saving the session requires an unlocked Secret Service keyring on this host"
        : "saving the session requires an unlocked credential store on this host";
    return [
      `${sessionSentence(audience.session)} Prefer an API key: ${apiKeyAlternative(audience)}`,
      "",
      `Or finish signing in with the device code below in any browser (${storeNote}; press Ctrl+C to stop). ${waiting}`,
      `Your code: ${input.userCode}`,
      `Approve sign-in: ${input.approvalUrl}`,
    ].join("\n");
  }
  const lines: string[] = [];
  if (audience.kind === "agent") {
    lines.push(
      `Finish signing in to Inth in a browser on this machine. ${waiting}`,
      `Your code: ${input.userCode}`,
      `Approve sign-in: ${input.approvalUrl}`,
      "Coding agent: keep this command running and give the user the approval URL. Sign-in completes when they approve it in a browser."
    );
  } else {
    lines.push(
      `Finish signing in to Inth in your browser. ${waiting}`,
      `Your code: ${input.userCode}`,
      `Approve sign-in: ${input.approvalUrl}`
    );
  }
  const stop =
    audience.kind === "agent"
      ? "stop this command first"
      : "press Ctrl+C to stop this sign-in";
  lines.push(
    "",
    `Other ways to authenticate (${stop}):`,
    `  API key: ${apiKeyAlternative(audience)}`
  );
  return lines.join("\n");
};

export const loginRefusedMessage = (
  audience: AuthAudience,
  explicitNonInteractive = false
): string => {
  if (audience.kind === "ci") {
    return `Cannot run interactive login in CI. ${apiKeyAlternative(audience)}`;
  }
  if (audience.kind === "remote") {
    let lead = "Browser login requires an interactive terminal.";
    if (audience.session === "ssh") {
      lead = "Browser login cannot run non-interactively in an SSH session.";
    } else if (audience.session === "cloud-sandbox") {
      lead = "Browser login cannot run in a cloud sandbox.";
    }
    return `${lead}\n${signInGuidance(audience)}`;
  }
  if (audience.kind === "agent" && explicitNonInteractive) {
    return `Browser login is disabled in JSON or non-interactive mode.\n${signInGuidance(audience)}`;
  }
  return `Browser login requires an interactive terminal.\n${signInGuidance(audience)}`;
};

export const signInTimeoutMessage = (
  timeoutSeconds: number,
  audience: AuthAudience
): string =>
  `The browser sign-in was not approved within ${formatWait(timeoutSeconds)}. Authenticate another way, or sign in again when the user can approve it.\n${signInGuidance(audience)}`;

export const notSignedInMessage = (audience: AuthAudience): string =>
  `You are not signed in.\n${signInGuidance(audience)}`;

export const expiredSessionMessage = (
  audience: AuthAudience,
  detail: string
): string => {
  if (audience.kind === "ci" || audience.kind === "remote") {
    return `Your sign-in expired or was revoked. ${detail}\n${signInGuidance(audience)}`;
  }
  return `Your sign-in expired or was revoked. Run \`inth login\` again. ${detail}\n${signInGuidance(audience)}`;
};

export const expiredApprovalMessage = (
  audience: AuthAudience,
  detail = ""
): string => {
  const suffix = detail ? ` ${detail}` : "";
  if (audience.kind === "ci" || audience.kind === "remote") {
    return `The approval code expired.${suffix}\n${signInGuidance(audience)}`;
  }
  return `The approval code expired. Run \`inth login\` to start again.${suffix}\n${signInGuidance(audience)}`;
};

export const claimReminderMessage = (
  expirySummary: string,
  envFile: string,
  audience: AuthAudience
): string => {
  const base = `Temporary sandbox project expires ${expirySummary}. Credentials written to ${envFile}.`;
  if (audience.kind === "ci") {
    return `${base} Claiming a temporary sandbox requires a person's browser sign-in outside CI. For CI commands that accept API keys: ${apiKeyAlternative(audience)}`;
  }
  if (audience.kind === "remote") {
    return `${base} Claiming a temporary sandbox requires a person's browser sign-in outside this remote session. For commands here that accept API keys, ${apiKeyAlternative(audience)}`;
  }
  if (audience.kind === "agent") {
    return `${base} To claim it into your organization, run "npx inth login" (keep the command running and give the user the approval URL), then run "npx inth claim --yes". For commands that accept API keys, ${apiKeyAlternative(audience)}`;
  }
  return `${base} Run "npx inth login" to claim it into your organization.`;
};

export const existingSandboxMessage = (
  projectUrl: string,
  expirySummary: string,
  audience: AuthAudience
): string => {
  const base = `This directory already has an active unclaimed sandbox in .inth/claim.json (${projectUrl}, expires ${expirySummary}).`;
  if (audience.kind === "ci") {
    return `${base} Claim it with a person's browser sign-in outside CI, or remove .inth/claim.json before provisioning a new sandbox. For CI commands that accept API keys: ${apiKeyAlternative(audience)}`;
  }
  if (audience.kind === "remote" && audience.session === "cloud-sandbox") {
    return `${base} Claim it with a person's browser sign-in outside this cloud sandbox, or remove .inth/claim.json before provisioning a new sandbox. For commands here that accept API keys, ${apiKeyAlternative(audience)}`;
  }
  return `${base} Run \`npx inth login\` or \`npx inth claim\` to claim it, or remove .inth/claim.json before provisioning a new sandbox.`;
};
