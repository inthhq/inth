/* eslint-disable no-plusplus -- Scan quoted strings one character at a time. */
/* eslint-disable prefer-named-capture-group -- Scriptc exposes numbered regex captures. */
import { CliError } from "./cli-error.ts";
import {
  isInthMcpUrl,
  MCP_OMIT_TOOLS_HEADER,
  MCP_TOOLSETS_HEADER,
  MCP_URL,
  parseInthMcpUrlOptions,
} from "./mcp-clients.ts";
import type { McpTomlHeaders } from "./mcp-clients.ts";
import type { ConfigEdit } from "./mcp-json.ts";

interface Section {
  start: number;
  end: number;
  inth: boolean;
  exactInth: boolean;
  inthHttpHeaders: boolean;
}

interface InlineHeaderEntry {
  key: string;
  value: string | null;
  raw: string;
}

interface ParsedInlineHeaders {
  entries: InlineHeaderEntry[];
  trailing: string;
}

interface ScannedTomlString {
  end: number;
  value: string;
}

interface ScannedInlineKey {
  end: number;
  key: string;
}

interface ScannedInlineValue {
  end: number;
  value: string | null;
}

interface TomlMetadata {
  url: string;
  toolsets?: string[];
  omitTools?: string[];
}

interface TextEdit {
  start: number;
  end: number;
  replacement: string;
}

const LAYOUT_CONFLICT_MESSAGE =
  "This TOML layout needs an edit in the client. Use a [mcp_servers.inth] table, then retry. No files were changed.";

const advanceQuoteState = (line: string, initialQuote: string): string => {
  let quote = initialQuote;
  for (let index = 0; index < line.length; index++) {
    const char = line.charAt(index);
    if (quote) {
      if (char === "\\" && quote.startsWith('"')) {
        index++;
        continue;
      }
      if (line.slice(index, index + quote.length) === quote) {
        index += quote.length - 1;
        quote = "";
      }
    } else {
      if (char === "#") {
        break;
      }
      if (char === '"' || char === "'") {
        quote =
          line.slice(index, index + 3) === char.repeat(3)
            ? char.repeat(3)
            : char;
        index += quote.length - 1;
      }
    }
  }
  return quote;
};

// The native TOML parser validates the document; this scanner only locates table
// spans. Keeping the original text preserves comments, ordering, and formatting.
const sections = (source: string): Section[] => {
  const result: Section[] = [];
  let offset = 0;
  let quote = "";
  for (const line of source.split("\n")) {
    if (!quote && /^\s*\[/u.test(line)) {
      const previous = result.at(-1);
      if (previous) {
        previous.end = offset;
      }
      const inth =
        /^\s*\[\s*(?:mcp_servers|"mcp_servers"|'mcp_servers')\s*\.\s*(?:inth|"inth"|'inth')\s*(?:\.|\])/u.test(
          line
        );
      const exactInth =
        /^\s*\[\s*(?:mcp_servers|"mcp_servers"|'mcp_servers')\s*\.\s*(?:inth|"inth"|'inth')\s*\][ \t\r]*(?:#.*)?$/u.test(
          line
        );
      const inthHttpHeaders =
        /^\s*\[\s*(?:mcp_servers|"mcp_servers"|'mcp_servers')\s*\.\s*(?:inth|"inth"|'inth')\s*\.\s*(?:http_headers|"http_headers"|'http_headers')\s*\][ \t\r]*(?:#.*)?$/u.test(
          line
        );
      result.push({
        end: source.length,
        exactInth,
        inth,
        inthHttpHeaders,
        start: offset,
      });
    }
    quote = advanceQuoteState(line, quote);
    offset += line.length + 1;
  }
  return result;
};

const scanTomlString = (
  text: string,
  start: number
): ScannedTomlString | null => {
  const quote = text.charAt(start);
  if (quote === '"') {
    let index = start + 1;
    while (index < text.length) {
      const char = text.charAt(index);
      if (char === "\\") {
        index += 2;
        continue;
      }
      if (char === '"') {
        try {
          // SAFETY: Matching quotes identify a TOML basic string compatible with JSON escapes.
          const value = JSON.parse(text.slice(start, index + 1)) as string;
          return { end: index + 1, value };
        } catch {
          return null;
        }
      }
      index++;
    }
    return null;
  }
  if (quote === "'") {
    const close = text.indexOf("'", start + 1);
    if (close === -1) {
      return null;
    }
    return { end: close + 1, value: text.slice(start + 1, close) };
  }
  return null;
};

const skipInlineSpaces = (text: string, start: number): number => {
  let index = start;
  while (
    index < text.length &&
    (text.charAt(index) === " " || text.charAt(index) === "\t")
  ) {
    index++;
  }
  return index;
};

const scanInlineKey = (
  rest: string,
  start: number
): ScannedInlineKey | null => {
  const first = rest.charAt(start);
  if (first === '"' || first === "'") {
    const parsed = scanTomlString(rest, start);
    return parsed ? { end: parsed.end, key: parsed.value } : null;
  }
  let end = start;
  while (end < rest.length && /[A-Za-z0-9_-]/u.test(rest.charAt(end))) {
    end++;
  }
  const key = rest.slice(start, end);
  return key ? { end, key } : null;
};

const scanInlineValue = (
  rest: string,
  start: number
): ScannedInlineValue | null => {
  const first = rest.charAt(start);
  if (first === '"' || first === "'") {
    const parsed = scanTomlString(rest, start);
    if (!parsed) {
      return null;
    }
    const { end, value } = parsed;
    return { end, value };
  }
  let end = start;
  while (end < rest.length && !/[,}\s#]/u.test(rest.charAt(end))) {
    end++;
  }
  return end > start ? { end, value: null } : null;
};

const parseInlineHeaders = (rest: string): ParsedInlineHeaders | null => {
  if (!rest.startsWith("{")) {
    return null;
  }
  let index = skipInlineSpaces(rest, 1);
  const entries: InlineHeaderEntry[] = [];
  while (index < rest.length && rest.charAt(index) !== "}") {
    const entryStart = index;
    const scannedKey = scanInlineKey(rest, index);
    if (!scannedKey) {
      return null;
    }
    index = skipInlineSpaces(rest, scannedKey.end);
    if (rest.charAt(index) !== "=") {
      return null;
    }
    index = skipInlineSpaces(rest, index + 1);
    const scannedValue = scanInlineValue(rest, index);
    if (!scannedValue) {
      return null;
    }
    entries.push({
      key: scannedKey.key,
      raw: rest.slice(entryStart, scannedValue.end).trim(),
      value: scannedValue.value,
    });
    index = skipInlineSpaces(rest, scannedValue.end);
    if (rest.charAt(index) === ",") {
      index = skipInlineSpaces(rest, index + 1);
    } else if (rest.charAt(index) !== "}") {
      return null;
    }
  }
  if (rest.charAt(index) !== "}") {
    return null;
  }
  const trailing = rest.slice(index + 1);
  if (trailing && !/^[ \t]*(?:#.*)?$/u.test(trailing)) {
    return null;
  }
  return { entries, trailing };
};

const formatTomlHttpHeaders = (headers?: McpTomlHeaders): string => {
  const entries: string[] = [];
  if (headers?.toolsets) {
    entries.push(
      `"${MCP_TOOLSETS_HEADER}" = ${JSON.stringify(headers.toolsets)}`
    );
  }
  if (headers?.omitTools) {
    entries.push(
      `"${MCP_OMIT_TOOLS_HEADER}" = ${JSON.stringify(headers.omitTools)}`
    );
  }
  return entries.length > 0 ? `http_headers = { ${entries.join(", ")} }` : "";
};

const splitList = (value: string | null): string[] | undefined => {
  if (!value) {
    return undefined;
  }
  const items = value
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  return items.length > 0 ? items : undefined;
};

interface TomlSectionLine {
  content: string;
  ending: string;
  start: number;
  end: number;
}

const sectionLines = (source: string, section: Section): TomlSectionLine[] => {
  const lines: TomlSectionLine[] = [];
  let cursor = section.start;
  while (cursor < section.end) {
    const newline = source.indexOf("\n", cursor);
    const lineEnd =
      newline === -1 || newline >= section.end ? section.end : newline + 1;
    const raw = source.slice(cursor, lineEnd);
    let content = raw;
    let ending = "";
    if (raw.endsWith("\r\n")) {
      content = raw.slice(0, -2);
      ending = "\r\n";
    } else if (raw.endsWith("\n")) {
      content = raw.slice(0, -1);
      ending = "\n";
    }
    lines.push({ content, end: lineEnd, ending, start: cursor });
    cursor = lineEnd;
  }
  return lines;
};

const extractTomlMetadata = (source: string): TomlMetadata => {
  const allSections = sections(source);
  const inthSection = allSections.find((section) => section.exactInth);
  if (!inthSection) {
    return { url: MCP_URL };
  }
  let url = MCP_URL;
  let toolsetsHeader: string | null = null;
  let omitToolsHeader: string | null = null;
  let quote = "";
  const lines = sectionLines(source, inthSection);
  for (let index = 1; index < lines.length; index++) {
    const line = lines[index];
    if (!line) {
      continue;
    }
    if (!quote) {
      const urlMatch = /^[ \t]*(?:url|"url"|'url')[ \t]*=[ \t]*(.*)$/u.exec(
        line.content
      );
      if (urlMatch?.[1]) {
        const parsed = scanTomlString(urlMatch[1], 0);
        if (parsed && isInthMcpUrl(parsed.value)) {
          url = parsed.value;
        }
      }
      const headerMatch =
        /^[ \t]*(?:http_headers|"http_headers"|'http_headers')[ \t]*=[ \t]*(.*)$/u.exec(
          line.content
        );
      if (headerMatch?.[1]) {
        const parsed = parseInlineHeaders(headerMatch[1]);
        if (parsed) {
          for (const entry of parsed.entries) {
            const lower = entry.key.toLowerCase();
            if (lower === MCP_TOOLSETS_HEADER.toLowerCase()) {
              toolsetsHeader = entry.value;
            } else if (lower === MCP_OMIT_TOOLS_HEADER.toLowerCase()) {
              omitToolsHeader = entry.value;
            }
          }
        }
      }
    }
    quote = advanceQuoteState(line.content, quote);
  }
  const fromUrl = parseInthMcpUrlOptions(url);
  const toolsets = splitList(toolsetsHeader) ?? fromUrl.toolsets;
  const omitTools = splitList(omitToolsHeader) ?? fromUrl.omitTools;
  const result: TomlMetadata = { url };
  if (toolsets) {
    result.toolsets = toolsets;
  }
  if (omitTools) {
    result.omitTools = omitTools;
  }
  return result;
};

const buildUrlResetEdit = (line: TomlSectionLine): TextEdit | null => {
  const urlMatch = /^([ \t]*(?:url|"url"|'url')[ \t]*=[ \t]*)(.*)$/u.exec(
    line.content
  );
  if (urlMatch?.[1] === undefined || urlMatch[2] === undefined) {
    return null;
  }
  const parsed = scanTomlString(urlMatch[2], 0);
  if (!parsed) {
    return null;
  }
  const trailing = urlMatch[2].slice(parsed.end);
  if (
    (trailing && !/^[ \t]*(?:#.*)?$/u.test(trailing)) ||
    parsed.value === MCP_URL ||
    !isInthMcpUrl(parsed.value)
  ) {
    return null;
  }
  const valueStart = line.start + urlMatch[1].length;
  return {
    end: valueStart + parsed.end,
    replacement: `"${MCP_URL}"`,
    start: valueStart,
  };
};

const buildHeaderUpdateEdit = (
  line: TomlSectionLine,
  indent: string,
  rawTable: string,
  headers: McpTomlHeaders
): TextEdit | null => {
  const parsed = parseInlineHeaders(rawTable);
  if (!parsed) {
    throw new CliError("config_conflict", LAYOUT_CONFLICT_MESSAGE);
  }
  let existingToolsets: string | null = null;
  let existingOmitTools: string | null = null;
  const keptEntries: string[] = [];
  for (const entry of parsed.entries) {
    const lower = entry.key.toLowerCase();
    if (lower === MCP_TOOLSETS_HEADER.toLowerCase()) {
      existingToolsets = entry.value;
    } else if (lower === MCP_OMIT_TOOLS_HEADER.toLowerCase()) {
      existingOmitTools = entry.value;
    } else {
      keptEntries.push(entry.raw);
    }
  }
  if (
    existingToolsets === headers.toolsets &&
    existingOmitTools === headers.omitTools
  ) {
    return null;
  }
  const nextEntries = [...keptEntries];
  if (headers.toolsets) {
    nextEntries.push(
      `"${MCP_TOOLSETS_HEADER}" = ${JSON.stringify(headers.toolsets)}`
    );
  }
  if (headers.omitTools) {
    nextEntries.push(
      `"${MCP_OMIT_TOOLS_HEADER}" = ${JSON.stringify(headers.omitTools)}`
    );
  }
  let replacement = "";
  if (nextEntries.length > 0) {
    replacement = `${indent}http_headers = { ${nextEntries.join(", ")} }${parsed.trailing}${line.ending}`;
  } else if (parsed.trailing.trim()) {
    replacement = `${indent}${parsed.trailing.trim()}${line.ending}`;
  }
  return {
    end: line.end,
    replacement,
    start: line.start,
  };
};

const buildAppendHeadersEdit = (
  source: string,
  section: Section,
  headers: McpTomlHeaders,
  newline: string
): TextEdit | null => {
  const headerLine = formatTomlHttpHeaders(headers);
  if (!headerLine) {
    return null;
  }
  const block = source.slice(section.start, section.end);
  const suffix = /(?:\r?\n[ \t]*(?:#[^\n]*)?)*$/u.exec(block)?.[0] ?? "";
  const insertAt = section.end - suffix.length;
  return {
    end: insertAt,
    replacement: `${newline}${headerLine}${suffix ? "" : newline}`,
    start: insertAt,
  };
};

const updateTomlInthSection = (
  source: string,
  headers: McpTomlHeaders
): string => {
  const allSections = sections(source);
  const exactSections = allSections.filter((section) => section.exactInth);
  const [section] = exactSections;
  if (
    !section ||
    exactSections.length !== 1 ||
    allSections.some((entry) => entry.inthHttpHeaders)
  ) {
    throw new CliError("config_conflict", LAYOUT_CONFLICT_MESSAGE);
  }
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = sectionLines(source, section);
  const edits: TextEdit[] = [];
  let foundHeaders = false;
  let quote = "";
  for (let index = 1; index < lines.length; index++) {
    const line = lines[index];
    if (!line) {
      continue;
    }
    if (!quote) {
      if (
        /^[ \t]*(?:http_headers|"http_headers"|'http_headers')[ \t]*\./u.test(
          line.content
        )
      ) {
        throw new CliError("config_conflict", LAYOUT_CONFLICT_MESSAGE);
      }
      const urlEdit = buildUrlResetEdit(line);
      if (urlEdit) {
        edits.push(urlEdit);
      }
      const headerMatch =
        /^([ \t]*)(?:http_headers|"http_headers"|'http_headers')[ \t]*=[ \t]*(.*)$/u.exec(
          line.content
        );
      if (headerMatch?.[1] !== undefined && headerMatch[2] !== undefined) {
        if (foundHeaders) {
          throw new CliError("config_conflict", LAYOUT_CONFLICT_MESSAGE);
        }
        foundHeaders = true;
        const headerEdit = buildHeaderUpdateEdit(
          line,
          headerMatch[1],
          headerMatch[2],
          headers
        );
        if (headerEdit) {
          edits.push(headerEdit);
        }
      }
    }
    quote = advanceQuoteState(line.content, quote);
  }
  if (!foundHeaders) {
    const appendEdit = buildAppendHeadersEdit(
      source,
      section,
      headers,
      newline
    );
    if (appendEdit) {
      edits.push(appendEdit);
    }
  }
  if (edits.length === 0) {
    return source;
  }
  let next = source;
  for (const edit of edits.toSorted(
    (left, right) => right.start - left.start
  )) {
    next = next.slice(0, edit.start) + edit.replacement + next.slice(edit.end);
  }
  return next;
};

const updateExistingToml = (
  source: string,
  status: (value: string) => number,
  headers: McpTomlHeaders | undefined,
  updateHeaders: boolean
): ConfigEdit => {
  if (!updateHeaders) {
    return {
      changed: false,
      configured: true,
      source,
      ...extractTomlMetadata(source),
    };
  }
  const desired: McpTomlHeaders = headers ?? {
    omitTools: null,
    toolsets: null,
  };
  const next = updateTomlInthSection(source, desired);
  if (next === source) {
    return {
      changed: false,
      configured: true,
      source,
      ...extractTomlMetadata(source),
    };
  }
  if (status(next) !== 1) {
    throw new CliError("config_conflict", LAYOUT_CONFLICT_MESSAGE);
  }
  return {
    changed: true,
    configured: true,
    source: next,
    ...extractTomlMetadata(next),
  };
};

const removeTomlInth = (source: string): string => {
  let next = source;
  const targets = sections(source)
    .filter((section) => section.inth)
    .toReversed();
  for (const target of targets) {
    const block = source.slice(target.start, target.end);
    const suffix = /(?:\r?\n[ \t]*(?:#[^\n]*)?)*$/u.exec(block)?.[0] ?? "";
    const trailing = suffix.includes("#") ? suffix : "";
    next = next.slice(0, target.start) + trailing + next.slice(target.end);
  }
  return next;
};

const appendTomlInth = (source: string, headers?: McpTomlHeaders): string => {
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const headerLine = formatTomlHttpHeaders(headers);
  const leading = source && !source.endsWith("\n") ? newline : "";
  const extra = headerLine ? `${headerLine}${newline}` : "";
  return `${source}${leading}[mcp_servers.inth]${newline}url = "${MCP_URL}"${newline}${extra}`;
};

export const editMcpToml = (
  source: string,
  remove: boolean,
  status: (value: string) => number,
  inspect = false,
  headers?: McpTomlHeaders,
  updateHeaders = false
): ConfigEdit => {
  const current = status(source);
  if (current < 0) {
    throw new CliError(
      "invalid_config",
      "The TOML client configuration is invalid. Repair it before running inth mcp."
    );
  }
  if (current === 2) {
    throw new CliError(
      "config_conflict",
      'The client already has an "inth" entry for another server. Rename it in the client before continuing.'
    );
  }
  if (inspect) {
    return current === 1
      ? {
          changed: false,
          configured: true,
          source,
          ...extractTomlMetadata(source),
        }
      : { changed: false, configured: false, source };
  }
  if (current === 0 && remove) {
    return { changed: false, configured: false, source };
  }
  if (current === 1 && !remove) {
    return updateExistingToml(source, status, headers, updateHeaders);
  }
  const next = remove
    ? removeTomlInth(source)
    : appendTomlInth(source, headers);
  if (status(next) !== (remove ? 0 : 1)) {
    throw new CliError("config_conflict", LAYOUT_CONFLICT_MESSAGE);
  }
  if (remove) {
    return { changed: true, configured: false, source: next };
  }
  return {
    changed: true,
    configured: true,
    source: next,
    ...extractTomlMetadata(next),
  };
};
