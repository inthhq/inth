---
packages:
  "group:inth": patch
---

### Add `--toolsets` and `--omit-tools` to `inth mcp setup`

- Added `--toolsets <list>` and `--omit-tools <list>` to `inth mcp setup` and bare `inth mcp` to narrow the tools exposed by the hosted Inth MCP server.
- For JSON clients, setup writes `toolsets` and `omit_tools` query parameters on `https://api.inth.com/mcp` and updates existing Inth entries when filter flags are passed while preserving comments and unrelated settings.
- For TOML clients (Codex and Grok Build), setup keeps `url = "https://api.inth.com/mcp"` and writes `X-Inth-MCP-Toolsets` and `X-Inth-MCP-Omit-Tools` in `http_headers`.
- Updated `inth mcp list` and `inth mcp remove` to recognize query-parameterized Inth MCP URLs, and included `url`, `toolsets`, and `omitTools` in MCP command output.
