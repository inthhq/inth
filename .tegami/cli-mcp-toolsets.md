---
packages:
  "group:inth": patch
---

### Filter MCP tools with `--toolsets` and `--omit-tools`

`inth mcp setup` and `inth mcp` take `--toolsets <list>` and `--omit-tools <list>` to limit the tools the hosted Inth MCP server exposes. `inth mcp list` and `inth mcp remove` recognize filtered entries.
