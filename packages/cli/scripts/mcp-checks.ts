/* eslint-disable no-await-in-loop -- Each setup, read, and removal depends on the preceding step. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmod,
  mkdtemp,
  mkdir,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  MCP_CLIENTS,
  mcpLocation,
  mcpSupportsProject,
} from "../src/mcp-clients.ts";

const permissions = async (filename: string): Promise<string> => {
  if (process.platform !== "win32") {
    const info = await stat(filename);
    return String(info.mode % 0o1000);
  }
  // Include ownership so replacing a config cannot silently change its owner.
  const result = spawnSync(
    "pwsh.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "$ErrorActionPreference = 'Stop'; $acl = Get-Acl -LiteralPath $env:INTH_ACL_TEST_PATH; $acl.GetSecurityDescriptorSddlForm([System.Security.AccessControl.AccessControlSections]'Owner, Access')",
    ],
    {
      encoding: "utf-8",
      env: { ...process.env, INTH_ACL_TEST_PATH: filename },
      timeout: 5000,
    }
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};

interface McpInvokeOutput {
  status: number | null;
  stdout: string;
  stderr: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Parsed JSON envelope checked directly by test assertions.
  data: any;
}

type McpInvoker = (
  args: string[],
  overrides?: NodeJS.ProcessEnv
) => McpInvokeOutput;

const verifyJsonFilterEdgeCases = async (
  filename: string,
  invoke: McpInvoker
): Promise<void> => {
  // Preserve unrelated query params when rewriting --toolsets.
  await writeFile(
    filename,
    '{\n  "mcpServers": {\n    "inth": {\n      "url": "https://api.inth.com/mcp?profile=team&toolsets=core"\n    }\n  }\n}\n'
  );
  const queryUpdated = invoke([
    "setup",
    "--agent",
    "cursor",
    "--scope",
    "project",
    "--toolsets",
    "billing",
  ]);
  assert.equal(queryUpdated.status, 0, queryUpdated.stdout);
  assert.equal(queryUpdated.data.data.results[0].changed, true);
  assert.equal(
    queryUpdated.data.data.results[0].url,
    "https://api.inth.com/mcp?profile=team&toolsets=billing"
  );
  assert.equal(
    JSON.parse(await readFile(filename, "utf-8")).mcpServers.inth.url,
    "https://api.inth.com/mcp?profile=team&toolsets=billing"
  );

  // Strip managed filter headers on explicit --toolsets all while keeping custom headers.
  await writeFile(
    filename,
    '{\n  "mcpServers": {\n    "inth": {\n      "url": "https://api.inth.com/mcp",\n      "headers": {\n        "X-Inth-MCP-Toolsets": "core",\n        "X-Custom": "keep"\n      }\n    }\n  }\n}\n'
  );
  const headerCleared = invoke([
    "setup",
    "--agent",
    "cursor",
    "--scope",
    "project",
    "--toolsets",
    "all",
  ]);
  assert.equal(headerCleared.status, 0, headerCleared.stdout);
  assert.equal(headerCleared.data.data.toolsets, undefined);
  assert.equal(headerCleared.data.data.results[0].changed, true);
  assert.deepEqual(
    JSON.parse(await readFile(filename, "utf-8")).mcpServers.inth.headers,
    { "X-Custom": "keep" }
  );
  assert.equal(
    invoke(["remove", "--agent", "cursor", "--scope", "project"]).status,
    0
  );
};

const verifyTomlSubtableAndCrlf = async (
  codexFile: string,
  invoke: McpInvoker
): Promise<void> => {
  // Query parameters take precedence over headers in list metadata, matching hosted server precedence.
  await writeFile(
    codexFile,
    '[mcp_servers.inth]\nurl = "https://api.inth.com/mcp?toolsets=core"\nhttp_headers = { "X-Inth-MCP-Toolsets" = "billing", "X-Inth-MCP-Omit-Tools" = "start_website_scan" }\n'
  );
  const precedenceList = invoke([
    "list",
    "--agent",
    "codex",
    "--scope",
    "project",
  ]);
  assert.equal(precedenceList.status, 0, precedenceList.stdout);
  assert.deepEqual(precedenceList.data.data.results[0].toolsets, ["core"]);
  assert.deepEqual(precedenceList.data.data.results[0].omitTools, [
    "start_website_scan",
  ]);

  // Explicit --toolsets updates [mcp_servers.inth.http_headers] subtable directly and preserves custom headers and comments.
  const subtableWithCustom =
    '[mcp_servers.inth]\nurl = "https://api.inth.com/mcp"\n\n[mcp_servers.inth.http_headers]\n# Preserve subtable comment\n"X-Custom" = "keep"\n"X-Inth-MCP-Toolsets" = "core"\n';
  await writeFile(codexFile, subtableWithCustom);
  const subtableUpdated = invoke([
    "setup",
    "--agent",
    "codex",
    "--scope",
    "project",
    "--toolsets",
    "billing",
  ]);
  assert.equal(subtableUpdated.status, 0, subtableUpdated.stdout);
  assert.equal(subtableUpdated.data.data.results[0].changed, true);
  assert.deepEqual(subtableUpdated.data.data.results[0].toolsets, ["billing"]);
  const afterSubtableUpdate = await readFile(codexFile, "utf-8");
  assert.match(afterSubtableUpdate, /# Preserve subtable comment/u);
  assert.match(afterSubtableUpdate, /"X-Custom" = "keep"/u);
  assert.match(afterSubtableUpdate, /"X-Inth-MCP-Toolsets" = "billing"/u);

  const subtableClearedWithCustom = invoke([
    "setup",
    "--agent",
    "codex",
    "--scope",
    "project",
    "--toolsets",
    "all",
  ]);
  assert.equal(
    subtableClearedWithCustom.status,
    0,
    subtableClearedWithCustom.stdout
  );
  assert.equal(subtableClearedWithCustom.data.data.toolsets, undefined);
  assert.equal(subtableClearedWithCustom.data.data.results[0].changed, true);
  const afterSubtableClearCustom = await readFile(codexFile, "utf-8");
  assert.match(
    afterSubtableClearCustom,
    /\[mcp_servers\.inth\.http_headers\]/u
  );
  assert.match(afterSubtableClearCustom, /"X-Custom" = "keep"/u);
  assert.ok(!afterSubtableClearCustom.includes("X-Inth-MCP-Toolsets"));

  // Removing the last key from [mcp_servers.inth.http_headers] via --toolsets all removes the empty subtable.
  await writeFile(
    codexFile,
    '[mcp_servers.inth]\nurl = "https://api.inth.com/mcp"\n\n[mcp_servers.inth.http_headers]\n"X-Inth-MCP-Toolsets" = "core"\n'
  );
  const subtableRemoved = invoke([
    "setup",
    "--agent",
    "codex",
    "--scope",
    "project",
    "--toolsets",
    "all",
  ]);
  assert.equal(subtableRemoved.status, 0, subtableRemoved.stdout);
  assert.equal(subtableRemoved.data.data.results[0].changed, true);
  assert.equal(
    await readFile(codexFile, "utf-8"),
    '[mcp_servers.inth]\nurl = "https://api.inth.com/mcp"\n'
  );

  // Removing the last key from a commented [mcp_servers.inth.http_headers] subtable preserves comments.
  await writeFile(
    codexFile,
    '[mcp_servers.inth]\nurl = "https://api.inth.com/mcp"\n\n[mcp_servers.inth.http_headers]\n# Keep this note\n"X-Inth-MCP-Toolsets" = "core"\n'
  );
  const commentedSubtableCleared = invoke([
    "setup",
    "--agent",
    "codex",
    "--scope",
    "project",
    "--toolsets",
    "all",
  ]);
  assert.equal(
    commentedSubtableCleared.status,
    0,
    commentedSubtableCleared.stdout
  );
  assert.equal(commentedSubtableCleared.data.data.results[0].changed, true);
  const afterCommentedClear = await readFile(codexFile, "utf-8");
  assert.match(afterCommentedClear, /# Keep this note/u);
  assert.ok(!afterCommentedClear.includes("X-Inth-MCP-Toolsets"));

  // Explicit empty ?toolsets= takes precedence over http_headers (matching server behavior).
  await writeFile(
    codexFile,
    '[mcp_servers.inth]\nurl = "https://api.inth.com/mcp?toolsets="\nhttp_headers = { "X-Inth-MCP-Toolsets" = "core" }\n'
  );
  const emptyQueryList = invoke([
    "list",
    "--agent",
    "codex",
    "--scope",
    "project",
  ]);
  assert.equal(emptyQueryList.status, 0, emptyQueryList.stdout);
  assert.equal(emptyQueryList.data.data.results[0].toolsets, undefined);

  // CRLF table headers with trailing comments are recognized and updated cleanly.
  const crlfFixture =
    '[mcp_servers.inth] # comment\r\nurl = "https://api.inth.com/mcp"\r\n\r\n[mcp_servers.inth.http_headers] # comment\r\n"X-Inth-MCP-Toolsets" = "core"\r\n';
  await writeFile(codexFile, crlfFixture);
  const crlfList = invoke(["list", "--agent", "codex", "--scope", "project"]);
  assert.equal(crlfList.status, 0, crlfList.stdout);
  assert.deepEqual(crlfList.data.data.results[0].toolsets, ["core"]);
  const crlfUpdated = invoke([
    "setup",
    "--agent",
    "codex",
    "--scope",
    "project",
    "--toolsets",
    "billing",
  ]);
  assert.equal(crlfUpdated.status, 0, crlfUpdated.stdout);
  assert.equal(crlfUpdated.data.data.results[0].changed, true);
  const afterCrlf = await readFile(codexFile, "utf-8");
  assert.match(afterCrlf, /\[mcp_servers\.inth\] # comment\r\n/u);
  assert.match(afterCrlf, /\[mcp_servers\.inth\.http_headers\] # comment\r\n/u);
  assert.match(afterCrlf, /"X-Inth-MCP-Toolsets" = "billing"\r\n/u);
  assert.equal(
    invoke(["remove", "--agent", "codex", "--scope", "project"]).status,
    0
  );
};

const verifyMcpFiltering = async (
  binary: string,
  directory: string,
  env: NodeJS.ProcessEnv,
  invoke: McpInvoker
): Promise<void> => {
  const filename = path.join(directory, ".cursor/mcp.json");
  // Toolset and omit-tools filtering for JSON clients (Cursor)
  const cursorFixture =
    '{\n  // Preserve toolset comment\n  "mcpServers": {"other":{"url":"https://example.com"}}\n}\n';
  await writeFile(filename, cursorFixture);
  const cursorDryRun = invoke([
    "setup",
    "--agent",
    "cursor",
    "--scope",
    "project",
    "--toolsets",
    "core",
    "--omit-tools",
    "start_website_scan",
    "--dry-run",
  ]);
  assert.equal(cursorDryRun.status, 0, cursorDryRun.stdout);
  assert.equal(cursorDryRun.data.data.results[0].status, "would-add");
  assert.equal(
    cursorDryRun.data.data.results[0].url,
    "https://api.inth.com/mcp?toolsets=core&omit_tools=start_website_scan"
  );
  assert.equal(
    cursorDryRun.data.data.results[0].nextStep.command,
    "inth mcp setup --agent cursor --scope project --toolsets core --omit-tools start_website_scan"
  );
  assert.equal(await readFile(filename, "utf-8"), cursorFixture);

  const cursorSetup = invoke([
    "setup",
    "--agent",
    "cursor",
    "--scope",
    "project",
    "--toolsets",
    "core",
    "--omit-tools",
    "start_website_scan",
  ]);
  assert.equal(cursorSetup.status, 0, cursorSetup.stdout);
  assert.equal(cursorSetup.data.data.results[0].status, "configured");
  assert.equal(
    cursorSetup.data.data.url,
    "https://api.inth.com/mcp?toolsets=core&omit_tools=start_website_scan"
  );
  assert.deepEqual(cursorSetup.data.data.toolsets, ["core"]);
  assert.deepEqual(cursorSetup.data.data.omitTools, ["start_website_scan"]);
  assert.deepEqual(cursorSetup.data.data.results[0].toolsets, ["core"]);
  assert.deepEqual(cursorSetup.data.data.results[0].omitTools, [
    "start_website_scan",
  ]);
  const cursorInstalled = await readFile(filename, "utf-8");
  assert.match(cursorInstalled, /Preserve toolset comment/u);
  assert.match(
    cursorInstalled,
    /https:\/\/api\.inth\.com\/mcp\?toolsets=core&omit_tools=start_website_scan/u
  );

  // Repeating with the same flags or without filter flags stays unchanged.
  assert.equal(
    invoke([
      "setup",
      "--agent",
      "cursor",
      "--scope",
      "project",
      "--toolsets",
      "core",
      "--omit-tools",
      "start_website_scan",
    ]).data.data.results[0].status,
    "unchanged"
  );
  const cursorKeep = invoke([
    "setup",
    "--agent",
    "cursor",
    "--scope",
    "project",
  ]);
  assert.equal(cursorKeep.status, 0, cursorKeep.stdout);
  assert.equal(cursorKeep.data.data.results[0].status, "unchanged");
  assert.equal(
    cursorKeep.data.data.results[0].url,
    "https://api.inth.com/mcp?toolsets=core&omit_tools=start_website_scan"
  );
  assert.equal(await readFile(filename, "utf-8"), cursorInstalled);

  // List recognizes query-parameterized Inth URLs.
  const cursorListed = invoke([
    "list",
    "--agent",
    "cursor",
    "--scope",
    "project",
  ]);
  assert.equal(cursorListed.status, 0, cursorListed.stdout);
  assert.equal(cursorListed.data.data.results[0].status, "configured");
  assert.equal(
    cursorListed.data.data.results[0].url,
    "https://api.inth.com/mcp?toolsets=core&omit_tools=start_website_scan"
  );
  assert.deepEqual(cursorListed.data.data.results[0].toolsets, ["core"]);
  assert.deepEqual(cursorListed.data.data.results[0].omitTools, [
    "start_website_scan",
  ]);

  // Bare `inth mcp` accepts --toolsets and normalizes/deduplicates values.
  const cursorUpdated = invoke([
    "--agent",
    "cursor",
    "--scope",
    "project",
    "--toolsets",
    " Core , BILLING , core ",
  ]);
  assert.equal(cursorUpdated.status, 0, cursorUpdated.stdout);
  assert.equal(cursorUpdated.data.data.results[0].status, "configured");
  assert.equal(cursorUpdated.data.data.results[0].changed, true);
  assert.equal(
    cursorUpdated.data.data.results[0].url,
    "https://api.inth.com/mcp?toolsets=core,billing"
  );
  const cursorAfterUpdate = await readFile(filename, "utf-8");
  assert.match(cursorAfterUpdate, /Preserve toolset comment/u);
  assert.match(cursorAfterUpdate, /https:\/\/example\.com/u);
  assert.match(
    cursorAfterUpdate,
    /https:\/\/api\.inth\.com\/mcp\?toolsets=core,billing/u
  );

  // --toolsets all resets to the bare URL cleanly and does not emit toolsets: ["all"].
  const cursorReset = invoke([
    "setup",
    "--agent",
    "cursor",
    "--scope",
    "project",
    "--toolsets",
    "all",
  ]);
  assert.equal(cursorReset.status, 0, cursorReset.stdout);
  assert.equal(cursorReset.data.data.toolsets, undefined);
  assert.equal(cursorReset.data.data.results[0].changed, true);
  assert.equal(cursorReset.data.data.results[0].toolsets, undefined);
  assert.equal(
    cursorReset.data.data.results[0].url,
    "https://api.inth.com/mcp"
  );
  const cursorBare = await readFile(filename, "utf-8");
  assert.match(cursorBare, /"url":\s*"https:\/\/api\.inth\.com\/mcp"/u);

  // Re-apply parameterized URL, then verify remove deletes it cleanly.
  assert.equal(
    invoke([
      "setup",
      "--agent",
      "cursor",
      "--scope",
      "project",
      "--toolsets",
      "core",
    ]).status,
    0
  );
  assert.equal(
    invoke(["remove", "--agent", "cursor", "--scope", "project"]).status,
    0
  );
  assert.equal(
    invoke(["list", "--agent", "cursor", "--scope", "project"]).data.data
      .results[0].status,
    "not-configured"
  );
  const cursorAfterRemove = await readFile(filename, "utf-8");
  assert.match(cursorAfterRemove, /Preserve toolset comment/u);
  assert.match(cursorAfterRemove, /https:\/\/example\.com/u);

  // Toolset and omit-tools filtering for TOML clients (Codex and Grok Build)
  const codexFile = path.join(directory, ".codex/config.toml");
  const codexFixture =
    '# Preserve codex comment\nmodel = "example"\n\n[mcp_servers.other]\nurl = "https://example.com"\n';
  await writeFile(codexFile, codexFixture);
  const codexSetup = invoke([
    "setup",
    "--agent",
    "codex",
    "--scope",
    "project",
    "--toolsets",
    "core,billing",
    "--omit-tools",
    "start_website_scan",
  ]);
  assert.equal(codexSetup.status, 0, codexSetup.stdout);
  assert.equal(codexSetup.data.data.results[0].status, "configured");
  assert.equal(codexSetup.data.data.results[0].url, "https://api.inth.com/mcp");
  assert.deepEqual(codexSetup.data.data.results[0].toolsets, [
    "core",
    "billing",
  ]);
  assert.deepEqual(codexSetup.data.data.results[0].omitTools, [
    "start_website_scan",
  ]);
  const codexInstalled = await readFile(codexFile, "utf-8");
  assert.match(codexInstalled, /Preserve codex comment/u);
  assert.match(codexInstalled, /url = "https:\/\/api\.inth\.com\/mcp"/u);
  assert.match(
    codexInstalled,
    /http_headers = \{ "X-Inth-MCP-Toolsets" = "core,billing", "X-Inth-MCP-Omit-Tools" = "start_website_scan" \}/u
  );

  // Human output shows URL, Toolsets, and Omit.
  const codexHuman = spawnSync(
    binary,
    [
      "mcp",
      "setup",
      "--agent",
      "codex",
      "--scope",
      "project",
      "--toolsets",
      "core,billing",
      "--omit-tools",
      "start_website_scan",
    ],
    { cwd: directory, encoding: "utf-8", env, timeout: 5000 }
  );
  assert.equal(codexHuman.status, 0, codexHuman.stderr);
  assert.match(codexHuman.stdout, /URL\s+https:\/\/api\.inth\.com\/mcp/u);
  assert.match(codexHuman.stdout, /Toolsets\s+core, billing/u);
  assert.match(codexHuman.stdout, /Omit\s+start_website_scan/u);

  // Re-running with same flags or without flags stays unchanged.
  assert.equal(
    invoke([
      "setup",
      "--agent",
      "codex",
      "--scope",
      "project",
      "--toolsets",
      "core,billing",
      "--omit-tools",
      "start_website_scan",
    ]).data.data.results[0].status,
    "unchanged"
  );
  assert.equal(
    invoke(["setup", "--agent", "codex", "--scope", "project"]).data.data
      .results[0].status,
    "unchanged"
  );
  assert.equal(await readFile(codexFile, "utf-8"), codexInstalled);

  // Updating --toolsets updates http_headers cleanly while preserving comments, custom headers, and other sections.
  await writeFile(
    codexFile,
    '# Preserve codex comment\nmodel = "example"\n\n[mcp_servers.inth]\nurl = "https://api.inth.com/mcp"\nhttp_headers = { "X-Custom" = "keep", "X-Inth-MCP-Toolsets" = "core,billing", "X-Inth-MCP-Omit-Tools" = "start_website_scan" }\n\n# Keep other section\n[mcp_servers.other]\nurl = "https://example.com"\n'
  );
  const codexUpdated = invoke([
    "setup",
    "--agent",
    "codex",
    "--scope",
    "project",
    "--toolsets",
    "core",
  ]);
  assert.equal(codexUpdated.status, 0, codexUpdated.stdout);
  assert.equal(codexUpdated.data.data.results[0].changed, true);
  const codexAfterUpdate = await readFile(codexFile, "utf-8");
  assert.match(codexAfterUpdate, /Preserve codex comment/u);
  assert.match(codexAfterUpdate, /# Keep other section/u);
  assert.match(codexAfterUpdate, /\[mcp_servers\.other\]/u);
  assert.match(
    codexAfterUpdate,
    /http_headers = \{ "X-Custom" = "keep", "X-Inth-MCP-Toolsets" = "core" \}/u
  );

  // --toolsets all clears Inth headers while preserving custom headers.
  const codexAllCustom = invoke([
    "setup",
    "--agent",
    "codex",
    "--scope",
    "project",
    "--toolsets",
    "all",
  ]);
  assert.equal(codexAllCustom.status, 0, codexAllCustom.stdout);
  assert.equal(codexAllCustom.data.data.results[0].changed, true);
  assert.match(
    await readFile(codexFile, "utf-8"),
    /http_headers = \{ "X-Custom" = "keep" \}/u
  );

  // List, update, reset, and remove handle query-parameterized URLs in TOML too.
  await writeFile(
    codexFile,
    '[mcp_servers.inth]\nurl = "https://api.inth.com/mcp?toolsets=core"\n'
  );
  const codexQueryList = invoke([
    "list",
    "--agent",
    "codex",
    "--scope",
    "project",
  ]);
  assert.equal(codexQueryList.status, 0, codexQueryList.stdout);
  assert.equal(codexQueryList.data.data.results[0].status, "configured");
  const codexFromQuery = invoke([
    "setup",
    "--agent",
    "codex",
    "--scope",
    "project",
    "--toolsets",
    "billing",
  ]);
  assert.equal(codexFromQuery.status, 0, codexFromQuery.stdout);
  assert.equal(codexFromQuery.data.data.results[0].changed, true);
  const codexMigrated = await readFile(codexFile, "utf-8");
  assert.equal(
    codexMigrated,
    '[mcp_servers.inth]\nurl = "https://api.inth.com/mcp"\nhttp_headers = { "X-Inth-MCP-Toolsets" = "billing" }\n'
  );
  const codexClearAll = invoke([
    "setup",
    "--agent",
    "codex",
    "--scope",
    "project",
    "--toolsets",
    "all",
  ]);
  assert.equal(codexClearAll.status, 0, codexClearAll.stdout);
  assert.equal(
    await readFile(codexFile, "utf-8"),
    '[mcp_servers.inth]\nurl = "https://api.inth.com/mcp"\n'
  );
  await writeFile(
    codexFile,
    '[mcp_servers.inth]\nurl = "https://api.inth.com/mcp?toolsets=core"\n'
  );
  assert.equal(
    invoke(["remove", "--agent", "codex", "--scope", "project"]).status,
    0
  );
  assert.equal(
    invoke(["list", "--agent", "codex", "--scope", "project"]).data.data
      .results[0].status,
    "not-configured"
  );

  // Triple-quoted and multiline TOML strings are parsed and reset cleanly.
  for (const multilineUrl of [
    '[mcp_servers.inth]\nurl = """https://api.inth.com/mcp?toolsets=core"""\n',
    '[mcp_servers.inth]\nurl = """\nhttps://api.inth.com/mcp?toolsets=core"""\n',
    "[mcp_servers.inth]\nurl = '''\nhttps://api.inth.com/mcp?toolsets=core'''\n",
  ]) {
    await writeFile(codexFile, multilineUrl);
    const listedMultiline = invoke([
      "list",
      "--agent",
      "codex",
      "--scope",
      "project",
    ]);
    assert.equal(listedMultiline.status, 0, listedMultiline.stdout);
    assert.equal(listedMultiline.data.data.results[0].status, "configured");
    assert.deepEqual(listedMultiline.data.data.results[0].toolsets, ["core"]);

    const resetMultiline = invoke([
      "setup",
      "--agent",
      "codex",
      "--scope",
      "project",
      "--toolsets",
      "all",
    ]);
    assert.equal(resetMultiline.status, 0, resetMultiline.stdout);
    assert.equal(resetMultiline.data.data.results[0].changed, true);
    assert.equal(
      resetMultiline.data.data.results[0].url,
      "https://api.inth.com/mcp"
    );
    assert.equal(
      await readFile(codexFile, "utf-8"),
      '[mcp_servers.inth]\nurl = "https://api.inth.com/mcp"\n'
    );
  }

  // Unrewritable url keys fail with config_conflict instead of silently returning unchanged.
  const escapedUrlKeyFixture =
    '[mcp_servers.inth]\n"\\u0075rl" = "https://api.inth.com/mcp?toolsets=core"\n';
  await writeFile(codexFile, escapedUrlKeyFixture);
  const escapedUrlReset = invoke([
    "setup",
    "--agent",
    "codex",
    "--scope",
    "project",
    "--toolsets",
    "all",
  ]);
  assert.equal(escapedUrlReset.status, 1, escapedUrlReset.stdout);
  assert.equal(escapedUrlReset.data.error.code, "config_conflict");
  assert.equal(await readFile(codexFile, "utf-8"), escapedUrlKeyFixture);

  // [mcp_servers.inth.http_headers] subtable metadata is reported by list and bare setup.
  const subtableFixture =
    '[mcp_servers.inth]\nurl = "https://api.inth.com/mcp"\n\n[mcp_servers.inth.http_headers]\n"X-Inth-MCP-Toolsets" = "core"\n"X-Inth-MCP-Omit-Tools" = "start_website_scan"\n';
  await writeFile(codexFile, subtableFixture);
  const subtableList = invoke([
    "list",
    "--agent",
    "codex",
    "--scope",
    "project",
  ]);
  assert.equal(subtableList.status, 0, subtableList.stdout);
  assert.equal(subtableList.data.data.results[0].status, "configured");
  assert.deepEqual(subtableList.data.data.results[0].toolsets, ["core"]);
  assert.deepEqual(subtableList.data.data.results[0].omitTools, [
    "start_website_scan",
  ]);
  const subtableKeep = invoke([
    "setup",
    "--agent",
    "codex",
    "--scope",
    "project",
  ]);
  assert.equal(subtableKeep.status, 0, subtableKeep.stdout);
  assert.equal(subtableKeep.data.data.results[0].status, "unchanged");
  assert.deepEqual(subtableKeep.data.data.results[0].toolsets, ["core"]);
  assert.deepEqual(subtableKeep.data.data.results[0].omitTools, [
    "start_website_scan",
  ]);
  assert.equal(await readFile(codexFile, "utf-8"), subtableFixture);
  assert.equal(
    invoke(["remove", "--agent", "codex", "--scope", "project"]).status,
    0
  );

  await verifyJsonFilterEdgeCases(filename, invoke);
  await verifyTomlSubtableAndCrlf(codexFile, invoke);

  // Grok Build uses the same TOML header layout.
  const grokSetup = invoke([
    "setup",
    "--agent",
    "grok-build",
    "--scope",
    "project",
    "--toolsets",
    "core",
  ]);
  assert.equal(grokSetup.status, 0, grokSetup.stdout);
  const grokInstalled = await readFile(
    path.join(directory, ".grok/config.toml"),
    "utf-8"
  );
  assert.match(grokInstalled, /url = "https:\/\/api\.inth\.com\/mcp"/u);
  assert.match(
    grokInstalled,
    /http_headers = \{ "X-Inth-MCP-Toolsets" = "core" \}/u
  );
  assert.equal(
    invoke(["remove", "--agent", "grok-build", "--scope", "project"]).status,
    0
  );

  // Validation errors for --toolsets and --omit-tools.
  for (const invalidArgs of [
    ["setup", "--agent", "cursor", "--scope", "project", "--toolsets", "bogus"],
    ["setup", "--agent", "cursor", "--scope", "project", "--toolsets", " , "],
    [
      "setup",
      "--agent",
      "cursor",
      "--scope",
      "project",
      "--omit-tools",
      "bad-tool!",
    ],
    [
      "setup",
      "--agent",
      "cursor",
      "--scope",
      "project",
      "--omit-tools",
      "123_invalid",
    ],
    ["list", "--agent", "cursor", "--scope", "project", "--toolsets", "core"],
    [
      "list",
      "--agent",
      "cursor",
      "--scope",
      "project",
      "--omit-tools",
      "start_website_scan",
    ],
    ["remove", "--agent", "cursor", "--scope", "project", "--toolsets", "core"],
    [
      "remove",
      "--agent",
      "cursor",
      "--scope",
      "project",
      "--omit-tools",
      "start_website_scan",
    ],
  ]) {
    const invalid = invoke(invalidArgs);
    assert.equal(invalid.status, 1, invalid.stdout);
    assert.equal(invalid.data.error.code, "usage_error");
  }
};

export const verifyMcp = async (binary: string): Promise<void> => {
  const directory = await realpath(
    await mkdtemp(path.join(os.tmpdir(), "inth-mcp-test-"))
  );
  const env = {
    ...process.env,
    APPDATA: path.join(directory, "appdata"),
    CLINE_DIR: path.join(directory, ".cline"),
    CODEX_HOME: path.join(directory, ".codex"),
    GROK_HOME: path.join(directory, ".grok"),
    HOME: directory,
    KIMI_CODE_HOME: path.join(directory, ".kimi-code"),
    PI_CODING_AGENT_DIR: path.join(directory, ".pi", "agent"),
    USERPROFILE: directory,
    XDG_CONFIG_HOME: path.join(directory, "config"),
    XDG_STATE_HOME: path.join(directory, "state"),
  };
  const invoke = (args: string[], overrides: NodeJS.ProcessEnv = {}) => {
    const result = spawnSync(binary, ["mcp", ...args, "--json"], {
      cwd: directory,
      encoding: "utf-8",
      env: { ...env, ...overrides },
      timeout: 5000,
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null, "MCP process was terminated.");
    assert.notEqual(result.status, null, "MCP process did not exit.");
    assert.equal(result.stderr, "");
    return { ...result, data: JSON.parse(result.stdout) };
  };
  try {
    const missing = invoke([]);
    assert.equal(missing.status, 1);
    assert.equal(missing.data.error.code, "interaction_required");
    const globalPreview = invoke(
      ["setup", "--agent", "opencode", "--scope", "global", "--dry-run"],
      { XDG_CONFIG_HOME: "relative-config" }
    );
    assert.equal(globalPreview.status, 0, globalPreview.stdout);
    assert.equal(
      globalPreview.data.data.results[0].path,
      path.join(directory, ".config", "opencode", "opencode.json")
    );
    for (const [agent, file, source] of [
      [
        "codex",
        ".codex/config.toml",
        '# Preserve this comment\nmodel = "example"\n',
      ],
      [
        "cursor",
        ".cursor/mcp.json",
        '{\n  // Preserve this comment\n  "mcpServers": {"other":{"url":"https://example.com"}}\n}\n',
      ],
      ["claude-code", ".mcp.json", "{}\n"],
      ["vscode", ".vscode/mcp.json", '{"servers":{}}\n'],
      ["opencode", "opencode.jsonc", '{// Preserve this comment\n"mcp":{}}\n'],
    ]) {
      assert.ok(agent && file && source);
      const filename = path.join(directory, file);
      await mkdir(path.dirname(filename), { recursive: true });
      await writeFile(filename, source);
      if (process.platform === "win32") {
        const grant = spawnSync(
          "icacls.exe",
          [filename, "/grant", "*S-1-5-11:(R)"],
          { encoding: "utf-8", timeout: 5000 }
        );
        assert.ifError(grant.error);
        assert.equal(grant.status, 0, grant.stderr);
      } else {
        await chmod(filename, 0o664);
      }
      const originalPermissions = await permissions(filename);
      const flags = ["--agent", agent, "--scope", "project"];
      const preview = invoke(["setup", ...flags, "--dry-run"]);
      assert.equal(preview.status, 0, preview.stdout);
      assert.equal(preview.data.data.results[0].status, "would-add");
      assert.equal(await readFile(filename, "utf-8"), source);
      const setup = invoke(["setup", ...flags]);
      assert.equal(setup.status, 0, setup.stdout);
      assert.equal(await permissions(filename), originalPermissions);
      assert.equal(setup.data.data.connectionVerified, false);
      if (agent === "codex") {
        assert.equal(
          setup.data.data.results[0].nextStep.command,
          "codex mcp login inth"
        );
        const human = spawnSync(binary, ["mcp", "setup", ...flags], {
          cwd: directory,
          encoding: "utf-8",
          env,
          timeout: 5000,
        });
        assert.equal(human.status, 0, human.stderr);
        assert.match(human.stdout, /Inth is configured in Codex/u);
        assert.ok(
          human.stdout.split("\n").includes("    codex mcp login inth")
        );
        assert.ok(!human.stdout.includes(directory));
      }
      const installed = await readFile(filename, "utf-8");
      assert.match(installed, /https:\/\/api.inth.com\/mcp/u);
      assert.equal(
        invoke(["setup", ...flags]).data.data.results[0].status,
        "unchanged"
      );
      assert.equal(await readFile(filename, "utf-8"), installed);
      assert.equal(
        invoke(["list", ...flags]).data.data.results[0].status,
        "configured"
      );
      assert.equal(invoke(["remove", ...flags]).status, 0);
      assert.equal(await permissions(filename), originalPermissions);
      assert.equal(
        invoke(["list", ...flags]).data.data.results[0].status,
        "not-configured"
      );
      const removed = await readFile(filename, "utf-8");
      if (source.includes("Preserve this comment")) {
        assert.match(removed, /Preserve this comment/u);
      }
      if (source.includes("https://example.com")) {
        assert.match(removed, /https:\/\/example.com/u);
      }
      if (["claude-code", "vscode", "opencode"].includes(agent)) {
        let key = "mcpServers";
        if (agent === "vscode") {
          key = "servers";
        }
        if (agent === "opencode") {
          key = "mcp";
        }
        const broken = JSON.stringify({
          [key]: {
            inth: {
              enabled: false,
              headers: { custom: "keep" },
              type: "local",
              url: "https://api.inth.com/mcp",
            },
          },
        });
        await writeFile(filename, broken);
        assert.equal(
          invoke(["list", ...flags]).data.data.results[0].status,
          "not-configured"
        );
        assert.equal(
          invoke(["setup", ...flags, "--dry-run"]).data.data.results[0].status,
          "would-add"
        );
        assert.equal(await readFile(filename, "utf-8"), broken);
        assert.equal(invoke(["setup", ...flags]).status, 0);
        const repaired = JSON.parse(await readFile(filename, "utf-8"))[key]
          .inth;
        assert.equal(repaired.type, agent === "opencode" ? "remote" : "http");
        if (agent === "opencode") {
          assert.equal(repaired.enabled, true);
        }
        assert.deepEqual(repaired.headers, { custom: "keep" });
        assert.equal(
          invoke(["setup", ...flags]).data.data.results[0].status,
          "unchanged"
        );
        assert.equal(
          invoke(["list", ...flags]).data.data.results[0].status,
          "configured"
        );
        assert.equal(invoke(["remove", ...flags]).status, 0);
      }
    }
    const environment = {
      appData: env.APPDATA,
      clineHome: env.CLINE_DIR,
      codexHome: env.CODEX_HOME,
      cwd: directory,
      grokHome: env.GROK_HOME,
      home: directory,
      kimiHome: env.KIMI_CODE_HOME,
      piHome: env.PI_CODING_AGENT_DIR,
      platform: process.platform,
      xdgConfig: env.XDG_CONFIG_HOME,
    };
    for (const agent of MCP_CLIENTS) {
      for (const scope of ["global", "project"]) {
        const flags = ["--agent", agent, "--scope", scope];
        if (scope === "project" && !mcpSupportsProject(agent)) {
          const rejected = invoke(["setup", ...flags]);
          assert.equal(rejected.status, 1, rejected.stdout);
          assert.equal(rejected.data.error.code, "usage_error");
          assert.match(rejected.data.error.message, /--scope global/u);
          continue;
        }
        const target = mcpLocation(agent, scope, environment);
        const preview = invoke(["setup", ...flags, "--dry-run"]);
        assert.equal(preview.status, 0, preview.stdout);
        const filename = preview.data.data.results[0].path;
        assert.ok(
          [target.path, ...target.candidates].includes(filename),
          filename
        );
        const setup = invoke(["setup", ...flags]);
        assert.equal(setup.status, 0, setup.stdout);
        assert.equal(setup.data.data.results[0].status, "configured");
        const installed = await readFile(filename, "utf-8");
        if (target.format === "json") {
          // The earlier OpenCode fixture intentionally contains comments.
          assert.match(installed, new RegExp(target.key, "u"));
          for (const field of Object.keys(JSON.parse(target.config))) {
            assert.ok(
              installed.includes(`"${field}"`),
              `${agent} missing ${field}`
            );
          }
        }
        assert.equal(
          invoke(["list", ...flags]).data.data.results[0].status,
          "configured"
        );
        assert.equal(
          invoke(["setup", ...flags]).data.data.results[0].status,
          "unchanged"
        );
        assert.equal(await readFile(filename, "utf-8"), installed);
        assert.equal(
          invoke(["remove", ...flags]).data.data.results[0].status,
          "removed"
        );
        assert.equal(
          invoke(["list", ...flags]).data.data.results[0].status,
          "not-configured"
        );
      }
    }
    assert.equal(
      invoke(["list", "--scope", "global"]).data.data.results.length,
      MCP_CLIENTS.length
    );
    assert.deepEqual(
      invoke(["list"]).data.data.results.map(
        (result: { agent: string }) => result.agent
      ),
      MCP_CLIENTS.filter(mcpSupportsProject)
    );
    assert.equal(
      invoke(["list", "--agent", "windsurf"]).data.data.results[0].scope,
      "global"
    );
    const filename = path.join(directory, ".cursor/mcp.json");
    for (const source of [
      '{"mcpServers":',
      '{"mcpServers":{"inth":{"url":"https://another.example"}}}',
    ]) {
      await writeFile(filename, source);
      const result = invoke([
        "setup",
        "--agent",
        "cursor",
        "--scope",
        "project",
      ]);
      assert.equal(result.status, 1, result.stdout);
      assert.equal(await readFile(filename, "utf-8"), source);
    }

    await verifyMcpFiltering(binary, directory, env, invoke);

    console.log(
      "Native MCP: all supported clients, dry runs, repeated setup, toolset filtering, list, removal, comments, and conflict preservation passed."
    );
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
};
