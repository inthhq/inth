import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
// eslint-disable-next-line unicorn/import-style -- Scriptc requires named node:path imports.
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

import type { BoilerplateFramework } from "../vendor/inth-setup/generate/index.ts";
import { CliError } from "./cli-error.ts";

export const CLAIM_BREADCRUMB_RELATIVE_PATH = ".inth/claim.json";
export const LOCAL_SECRET_ENV_FILE = ".env.local";
export const UNCLAIMED_DEFAULT_REGION = "eu-central-1";

export interface ClaimBreadcrumb {
  projectId: string;
  projectSlug: string;
  projectName: string;
  projectUrl: string;
  region: string;
  website?: string | null;
  claimToken: string;
  verificationUri: string;
  userCode: string;
  expiresAt: string;
  envFile: string;
  frameworkEnvVar: string | null;
}

export interface AnonymousProvisionResult {
  registrationId: string;
  projectId: string;
  projectSlug: string;
  projectName: string;
  projectUrl: string;
  secretKey: string;
  region: string;
  website: string | null;
  expiresAt: string;
  claimToken: string;
  verificationUri: string;
  userCode: string;
}

export interface ClaimStatusResult {
  status: string;
  projectId: string | null;
  projectName: string | null;
  projectSlug: string | null;
  projectUrl: string | null;
  region: string;
  website?: string | null;
  expiresAt: string;
  claimedAt: string | null;
}

export interface ClaimProjectResult {
  projectId: string;
  projectSlug: string;
  organizationSlug: string;
  projectUrl: string;
  canonicalProjectUrl: string;
  website?: string | null;
  secretKey: string | null;
  secretKeyId: string | null;
  secretKeyCreationFailed?: boolean;
}

/** Public project-URL env var expected by each framework adapter. */
export const frameworkProjectUrlEnvVar = (
  framework: BoilerplateFramework | undefined
): string | null => {
  switch (framework) {
    case "next-app":
    case "next-pages": {
      return "NEXT_PUBLIC_INTH_PROJECT_URL";
    }
    case "nuxt": {
      return "NUXT_PUBLIC_INTH_PROJECT_URL";
    }
    case "astro":
    case "astro-static":
    case "sveltekit": {
      return "PUBLIC_INTH_PROJECT_URL";
    }
    case "react":
    case "solid":
    case "vue":
    case "svelte":
    case "tanstack-start":
    case "javascript": {
      return "VITE_INTH_PROJECT_URL";
    }
    default: {
      return null;
    }
  }
};

const formatEnvValue = (value: string, alwaysQuote = false): string =>
  !alwaysQuote && /^[\w:/.\-?=%@+~]*$/u.test(value)
    ? value
    : JSON.stringify(value);

const ENV_VAR_NAME_PATTERN = /^[A-Z_][A-Z0-9_]*$/u;

const sanitizeRelativeProjectPath = (
  cwd: string,
  candidate: string | undefined
): string | null => {
  if (!candidate) {
    return null;
  }
  const trimmed = candidate.trim();
  if (!trimmed || isAbsolute(trimmed)) {
    return null;
  }
  const resolvedBase = resolve(cwd);
  const resolvedTarget = resolve(resolvedBase, trimmed);
  const rel = relative(resolvedBase, resolvedTarget);
  if (
    !rel ||
    rel === "." ||
    rel === ".." ||
    rel.startsWith("../") ||
    rel.startsWith("..\\") ||
    isAbsolute(rel)
  ) {
    return null;
  }
  return trimmed;
};

const atomicWriteFile = (
  filePath: string,
  content: string,
  mode?: number
): void => {
  mkdirSync(dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp.${randomBytes(6).toString("hex")}`;
  try {
    // Scriptc rejects `mode: undefined` in fs options, so omit the key.
    if (mode === undefined) {
      writeFileSync(tempPath, content, "utf-8");
    } else {
      writeFileSync(tempPath, content, { encoding: "utf-8", mode });
      if (process.platform !== "win32") {
        chmodSync(tempPath, mode);
      }
    }
    renameSync(tempPath, filePath);
  } catch (error) {
    try {
      unlinkSync(tempPath);
    } catch {
      // Preserve the original write/rename failure.
    }
    throw error;
  }
};

const hasGitDirectoryInAncestors = (cwd: string): boolean => {
  let current = resolve(cwd);
  while (true) {
    if (existsSync(join(current, ".git"))) {
      return true;
    }
    const parent = dirname(current);
    if (parent === current) {
      return false;
    }
    current = parent;
  }
};

const isGitAvailable = (): boolean => {
  try {
    execFileSync("git", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

const isGitTracked = (cwd: string, relativePath: string): boolean => {
  try {
    execFileSync("git", ["ls-files", "--error-unmatch", relativePath], {
      cwd,
      stdio: "ignore",
    });
    return true;
  } catch {
    if (hasGitDirectoryInAncestors(cwd) && !isGitAvailable()) {
      throw new CliError(
        "invalid_config",
        `Could not run git to verify whether ${relativePath} is tracked. Ensure git is installed and accessible before writing credentials.`
      );
    }
    return false;
  }
};

const isInsideGitWorkTree = (cwd: string): boolean => {
  try {
    execFileSync("git", ["rev-parse", "--is-inside-work-tree"], {
      cwd,
      stdio: "ignore",
    });
    return true;
  } catch {
    if (hasGitDirectoryInAncestors(cwd) && !isGitAvailable()) {
      throw new CliError(
        "invalid_config",
        "Could not run git to verify .gitignore safety in this git repository. Ensure git is installed and accessible before writing credentials."
      );
    }
    return false;
  }
};

const isGitIgnoredByGit = (cwd: string, relativePath: string): boolean => {
  try {
    execFileSync("git", ["check-ignore", "-q", relativePath], {
      cwd,
      stdio: "ignore",
    });
    return true;
  } catch {
    if (hasGitDirectoryInAncestors(cwd) && !isGitAvailable()) {
      throw new CliError(
        "invalid_config",
        `Could not run git to verify that ${relativePath} is gitignored. Ensure git is installed and accessible before writing credentials.`
      );
    }
    return false;
  }
};

const isEffectivelyIgnoredInContent = (
  content: string,
  entry: string
): boolean => {
  const normalizedEntry = entry.replace(/^\/+/u, "");
  let ignored = false;
  for (const rawLine of content.split(/\r?\n/u)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const negated = trimmed.startsWith("!");
    const pattern = (negated ? trimmed.slice(1) : trimmed).replace(/^\/+/u, "");
    if (pattern === normalizedEntry) {
      ignored = !negated;
    }
  }
  return ignored;
};

const ensureGitignoreEntries = (cwd: string, entries: string[]): void => {
  const gitignorePath = join(cwd, ".gitignore");
  const existing = existsSync(gitignorePath)
    ? readFileSync(gitignorePath, "utf-8")
    : "";
  const inGit = isInsideGitWorkTree(cwd);
  const missing = entries.filter((entry) => {
    if (!isEffectivelyIgnoredInContent(existing, entry)) {
      return true;
    }
    return inGit ? !isGitIgnoredByGit(cwd, entry) : false;
  });
  if (missing.length > 0) {
    const prefix =
      existing.length > 0 && !existing.endsWith("\n")
        ? `${existing}\n`
        : existing;
    const block = `${prefix}${missing.join("\n")}\n`;
    atomicWriteFile(gitignorePath, block);
  }
  if (inGit) {
    for (const entry of entries) {
      if (!isGitIgnoredByGit(cwd, entry)) {
        throw new CliError(
          "invalid_config",
          `${entry} is still not ignored by git (a nested .gitignore negation rule may override the root .gitignore). Remove the negation rule before writing credentials.`
        );
      }
    }
  }
};

export const assertLocalCredentialFilesSafe = (
  cwd: string,
  envFile: string = LOCAL_SECRET_ENV_FILE
): void => {
  if (isGitTracked(cwd, envFile)) {
    throw new CliError(
      "invalid_config",
      `${envFile} is tracked by git. Untrack it before writing INTH_SECRET_KEY.`
    );
  }
  if (isGitTracked(cwd, CLAIM_BREADCRUMB_RELATIVE_PATH)) {
    throw new CliError(
      "invalid_config",
      `${CLAIM_BREADCRUMB_RELATIVE_PATH} is tracked by git. Untrack it before writing claim credentials.`
    );
  }
  ensureGitignoreEntries(cwd, [envFile, CLAIM_BREADCRUMB_RELATIVE_PATH]);
};

const nextQuoteState = (
  text: string,
  activeQuote: '"' | "'" | null
): '"' | "'" | null => {
  let quote = activeQuote;
  for (let index = 0; index < text.length; index += 1) {
    const ch = text.slice(index, index + 1);
    if (quote === '"' && ch === "\\") {
      index += 1;
      continue;
    }
    if (quote === null && (ch === '"' || ch === "'")) {
      quote = ch;
    } else if (quote !== null && ch === quote) {
      quote = null;
    }
  }
  return quote;
};

const parseEnvLineKey = (trimmed: string): string | undefined =>
  trimmed
    .replace(/^export\s+/u, "")
    .split("=")[0]
    ?.trim();

const extractEnvValueText = (rawLine: string): string | null => {
  const eqIndex = rawLine.indexOf("=");
  if (eqIndex === -1) {
    return null;
  }
  return rawLine.slice(eqIndex + 1).trimStart();
};

const updatedLinesForEnv = (
  existing: string,
  remaining: Map<string, string>,
  removeKeys: Set<string>
): string[] => {
  const updatedLines: string[] = [];
  let activeQuote: '"' | "'" | null = null;
  let skippingMultiline = false;

  for (const rawLine of existing.split(/\r?\n/u)) {
    if (activeQuote !== null) {
      activeQuote = nextQuoteState(rawLine, activeQuote);
      if (!skippingMultiline) {
        updatedLines.push(rawLine);
      }
      if (activeQuote === null) {
        skippingMultiline = false;
      }
      continue;
    }

    const trimmed = rawLine.trim();
    const key =
      trimmed && !trimmed.startsWith("#") && trimmed.includes("=")
        ? parseEnvLineKey(trimmed)
        : undefined;
    const rhs = key ? extractEnvValueText(rawLine) : null;
    const startsMultilineQuote =
      rhs && (rhs.startsWith('"') || rhs.startsWith("'"))
        ? nextQuoteState(rhs, null)
        : null;

    if (key && removeKeys.has(key)) {
      if (startsMultilineQuote !== null) {
        activeQuote = startsMultilineQuote;
        skippingMultiline = true;
      }
      continue;
    }
    const value = key ? remaining.get(key) : undefined;
    if (key && value !== undefined) {
      updatedLines.push(
        `${key}=${formatEnvValue(value, key === "INTH_SECRET_KEY")}`
      );
      remaining.delete(key);
      removeKeys.add(key);
      if (startsMultilineQuote !== null) {
        activeQuote = startsMultilineQuote;
        skippingMultiline = true;
      }
    } else {
      updatedLines.push(rawLine);
      if (startsMultilineQuote !== null) {
        activeQuote = startsMultilineQuote;
        skippingMultiline = false;
      }
    }
  }
  return updatedLines;
};

/**
 * Atomically updates `.env.local` (or the specified env file) with private
 * credentials and public project URLs, preserving every unrelated line.
 * Refuses to write secrets into a git-tracked file and ensures `.gitignore`
 * covers both the env file and `.inth/claim.json`.
 */
export const writePrivateProjectEnv = (
  cwd: string,
  input: {
    envFile?: string;
    frameworkEnvVar?: string | null;
    projectUrl: string;
    removeSecretKey?: boolean;
    secretKey?: string | null;
  }
): string => {
  const envFile = input.envFile ?? LOCAL_SECRET_ENV_FILE;
  assertLocalCredentialFilesSafe(cwd, envFile);

  const assignments = new Map<string, string>();
  if (input.frameworkEnvVar && input.frameworkEnvVar !== "INTH_PROJECT_URL") {
    assignments.set(input.frameworkEnvVar, input.projectUrl);
  }
  assignments.set("INTH_PROJECT_URL", input.projectUrl);
  if (input.secretKey) {
    assignments.set("INTH_SECRET_KEY", input.secretKey);
  }
  const removeKeys = new Set<string>();
  if (input.removeSecretKey && !input.secretKey) {
    removeKeys.add("INTH_SECRET_KEY");
  }

  const targetPath = join(cwd, envFile);
  const existing = existsSync(targetPath)
    ? readFileSync(targetPath, "utf-8")
    : "";
  const remaining = new Map(assignments);
  const updatedLines = updatedLinesForEnv(existing, remaining, removeKeys);

  // Drop a trailing empty line from split before appending missing keys.
  while (updatedLines.length > 0 && updatedLines.at(-1) === "") {
    updatedLines.pop();
  }
  for (const [key, value] of remaining) {
    updatedLines.push(
      `${key}=${formatEnvValue(value, key === "INTH_SECRET_KEY")}`
    );
  }

  atomicWriteFile(targetPath, `${updatedLines.join("\n")}\n`, 0o600);
  return envFile;
};

/** Reads the effective project URL currently configured in `envFile`. */
export const readEffectiveProjectUrl = (
  cwd: string,
  envFile: string,
  frameworkEnvVar: string | null
): string | null => {
  const safeEnvFile = sanitizeRelativeProjectPath(cwd, envFile);
  if (!safeEnvFile) {
    return null;
  }
  const targetPath = join(cwd, safeEnvFile);
  if (!existsSync(targetPath)) {
    return null;
  }
  const values = new Map<string, string>();
  let activeQuote: '"' | "'" | null = null;
  for (const rawLine of readFileSync(targetPath, "utf-8").split(/\r?\n/u)) {
    if (activeQuote !== null) {
      activeQuote = nextQuoteState(rawLine, activeQuote);
      continue;
    }
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const key = trimmed
      .slice(0, eqIndex)
      .replace(/^export\s+/u, "")
      .trim();
    const rawValue = trimmed.slice(eqIndex + 1).trim();
    if (rawValue.startsWith('"') || rawValue.startsWith("'")) {
      const quote = rawValue.startsWith('"') ? '"' : "'";
      const endState = nextQuoteState(rawValue, null);
      if (endState !== null) {
        activeQuote = endState;
        continue;
      }
      const closingIndex = rawValue.indexOf(quote, 1);
      const value =
        closingIndex > 0 ? rawValue.slice(1, closingIndex) : rawValue.slice(1);
      values.set(key, value);
      continue;
    }
    const value = rawValue.replace(/\s+#.*$/u, "").trim();
    values.set(key, value);
  }
  if (frameworkEnvVar && values.has(frameworkEnvVar)) {
    return values.get(frameworkEnvVar) ?? null;
  }
  return values.get("INTH_PROJECT_URL") ?? null;
};

interface AnonymousProvisionWireClaim {
  user_code?: string;
  verification_uri?: string;
}

interface AnonymousProvisionWireBody {
  claim?: AnonymousProvisionWireClaim;
  claim_token?: string;
  error?: string;
  error_description?: string;
  expires_at?: string;
  project_id?: string;
  project_name?: string;
  project_slug?: string;
  project_url?: string;
  region?: string;
  registration_id?: string;
  secret_key?: string;
  website?: string | null;
}

interface ClaimStatusWireBody {
  data?: ClaimStatusResult;
  error?: { message?: string };
}

export const readClaimBreadcrumb = (cwd: string): ClaimBreadcrumb | null => {
  const targetPath = join(cwd, CLAIM_BREADCRUMB_RELATIVE_PATH);
  if (!existsSync(targetPath)) {
    return null;
  }
  try {
    // SAFETY: Validated for all required string fields immediately below.
    const parsed = JSON.parse(
      readFileSync(targetPath, "utf-8")
    ) as Partial<ClaimBreadcrumb>;
    if (
      !parsed.projectId ||
      !parsed.projectUrl ||
      !parsed.claimToken ||
      !parsed.expiresAt
    ) {
      return null;
    }
    const safeEnvFile =
      sanitizeRelativeProjectPath(cwd, parsed.envFile) ?? LOCAL_SECRET_ENV_FILE;
    const safeFrameworkEnvVar =
      parsed.frameworkEnvVar &&
      ENV_VAR_NAME_PATTERN.test(parsed.frameworkEnvVar)
        ? parsed.frameworkEnvVar
        : null;
    const breadcrumb: ClaimBreadcrumb = {
      claimToken: parsed.claimToken,
      envFile: safeEnvFile,
      expiresAt: parsed.expiresAt,
      frameworkEnvVar: safeFrameworkEnvVar,
      projectId: parsed.projectId,
      projectName: parsed.projectName ?? "Sandbox Project",
      projectSlug: parsed.projectSlug ?? "",
      projectUrl: parsed.projectUrl,
      region: parsed.region ?? UNCLAIMED_DEFAULT_REGION,
      userCode: parsed.userCode ?? "",
      verificationUri: parsed.verificationUri ?? "",
    };
    if (parsed.website) {
      breadcrumb.website = parsed.website;
    }
    return breadcrumb;
  } catch {
    return null;
  }
};

export const writeClaimBreadcrumb = (
  cwd: string,
  breadcrumb: ClaimBreadcrumb
): void => {
  const targetPath = join(cwd, CLAIM_BREADCRUMB_RELATIVE_PATH);
  atomicWriteFile(
    targetPath,
    `${JSON.stringify(breadcrumb, null, 2)}\n`,
    0o600
  );
};

export const removeClaimBreadcrumb = (cwd: string): void => {
  const targetPath = join(cwd, CLAIM_BREADCRUMB_RELATIVE_PATH);
  if (existsSync(targetPath)) {
    unlinkSync(targetPath);
  }
};

export interface ClaimHttpResponse {
  ok: boolean;
  status: number;
  text: string;
}

export type ClaimHttpPost = (
  url: string,
  body: string
) => Promise<ClaimHttpResponse>;

const defaultClaimHttpPost: ClaimHttpPost = async (url, body) => {
  const response = await fetch(url, {
    body,
    headers: {
      accept: "application/json",
      "content-type": "application/json",
    },
    method: "POST",
  });
  return {
    ok: response.ok,
    status: response.status,
    text: await response.text(),
  };
};

const decodeAnonymousProvision = (
  body: AnonymousProvisionWireBody,
  fallbackWebsite?: string
): AnonymousProvisionResult => {
  const claim = body.claim ?? {};
  if (
    !body.project_id ||
    !body.project_url ||
    !body.secret_key ||
    !body.claim_token ||
    !body.expires_at
  ) {
    throw new CliError(
      "invalid_response",
      "The API returned an incomplete anonymous project response."
    );
  }
  return {
    claimToken: body.claim_token,
    expiresAt: body.expires_at,
    projectId: body.project_id,
    projectName: body.project_name ?? "Sandbox Project",
    projectSlug: body.project_slug ?? "",
    projectUrl: body.project_url,
    region: body.region ?? UNCLAIMED_DEFAULT_REGION,
    registrationId: body.registration_id ?? "",
    secretKey: body.secret_key,
    userCode: claim.user_code ?? "",
    verificationUri: claim.verification_uri ?? "",
    website: body.website ?? fallbackWebsite ?? null,
  };
};

export const provisionAnonymousProject = async (
  apiOrigin: string,
  input: {
    projectName?: string;
    region?: string;
    source?: string;
    website?: string;
  },
  post: ClaimHttpPost = defaultClaimHttpPost
): Promise<AnonymousProvisionResult> => {
  const endpoint = `${apiOrigin.replace(/\/$/u, "")}/api/auth/agent/identity`;
  const response = await post(
    endpoint,
    JSON.stringify({
      project_name: input.projectName,
      region: input.region ?? UNCLAIMED_DEFAULT_REGION,
      source: input.source ?? "inth-cli",
      type: "anonymous",
      website: input.website,
    })
  );
  let body: AnonymousProvisionWireBody = {};
  try {
    // SAFETY: External API wire payload; required fields are verified below.
    body = JSON.parse(response.text) as AnonymousProvisionWireBody;
  } catch {
    // Handled below via status check.
  }
  if (!response.ok) {
    const message =
      body.error_description ??
      body.error ??
      `Anonymous project provisioning failed (HTTP ${response.status}).`;
    throw new CliError("command_failed", message, response.status);
  }
  return decodeAnonymousProvision(body, input.website);
};

export const formatExpirySummary = (
  expiresAt: string,
  nowMs = Date.now()
): string => {
  const expiresMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiresMs)) {
    return expiresAt;
  }
  const remainingMs = expiresMs - nowMs;
  const formattedDate = `${new Date(expiresMs).toISOString().slice(0, 16).replace("T", " ")} UTC`;
  if (remainingMs <= 0) {
    return `expired (${formattedDate})`;
  }
  if (remainingMs < 60 * 60 * 1000) {
    const minutes = Math.max(1, Math.ceil(remainingMs / 60_000));
    return `in ${minutes} minute${minutes === 1 ? "" : "s"} (${formattedDate})`;
  }
  const hours = Math.ceil(remainingMs / (60 * 60 * 1000));
  return `in ${hours} hour${hours === 1 ? "" : "s"} (${formattedDate})`;
};

export const formatClaimStatusLabel = (status: string): string =>
  status === "pending" ? "unclaimed" : status;

export const fetchClaimStatus = async (
  apiOrigin: string,
  claimToken: string,
  post: ClaimHttpPost = defaultClaimHttpPost
): Promise<ClaimStatusResult> => {
  const endpoint = `${apiOrigin.replace(/\/$/u, "")}/v1/projects/claim/status`;
  const response = await post(endpoint, JSON.stringify({ claimToken }));
  const { text } = response;
  let parsed: ClaimStatusWireBody | null = null;
  try {
    // SAFETY: Wire payload validated as non-null object with `data` immediately below.
    parsed = JSON.parse(text) as ClaimStatusWireBody | null;
  } catch {
    throw new CliError(
      "invalid_response",
      `Could not read claim status (HTTP ${response.status}).`,
      response.status
    );
  }
  if (!parsed) {
    throw new CliError(
      "invalid_response",
      `Could not read claim status (HTTP ${response.status}).`,
      response.status
    );
  }
  if (!response.ok || !parsed.data) {
    throw new CliError(
      "command_failed",
      parsed.error?.message ??
        `Could not read claim status (HTTP ${response.status}).`,
      response.status
    );
  }
  return parsed.data;
};
