/* eslint-disable no-plusplus -- Scan quoted strings one character at a time. */
/* eslint-disable prefer-named-capture-group -- Scriptc exposes numbered regex captures. */
import { CliError } from "./cli-error.ts";
import {
  isInthMcpUrl,
  MCP_OMIT_TOOLS_HEADER,
  MCP_TOOLSETS_HEADER,
  MCP_URL,
  parseInthMcpUrlQuery,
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

interface DecodedEscape {
  next: number;
  value: string;
}

interface HeaderFilterValues {
  omitTools: string | null;
  toolsets: string | null;
}

interface HeaderAssignment {
  key: string;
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

interface EditableInthSections {
  httpHeadersSection: Section | null;
  inthSection: Section;
}

interface SubtableManagedEntry {
  ending: string;
  indent: string;
  spanEnd: number;
  spanStart: number;
  trailing: string;
  value: string;
  valueEnd: number;
  valueStart: number;
}

interface ParsedSubtableHeaders {
  hasComments: boolean;
  hasCustomKeys: boolean;
  omitTools: SubtableManagedEntry | null;
  toolsets: SubtableManagedEntry | null;
}

const LAYOUT_CONFLICT_MESSAGE =
  "This TOML layout needs a manual edit in the client. Use a single [mcp_servers.inth] table without conflicting http_headers layouts, then retry. No files were changed.";

const URL_LINE_PATTERN = /^([ \t]*(?:url|"url"|'url')[ \t]*=[ \t]*)(.*)$/u;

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
        if (quote.length === 3) {
          let quotes = 3;
          while (
            quotes < 5 &&
            line.charAt(index + quotes) === quote.charAt(0)
          ) {
            quotes++;
          }
          index += quotes - 1;
        } else {
          index += quote.length - 1;
        }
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
    const lineNoCr = line.replace(/\r$/u, "");
    if (!quote && /^\s*\[/u.test(lineNoCr)) {
      const previous = result.at(-1);
      if (previous) {
        previous.end = offset;
      }
      const inth =
        /^\s*\[\s*(?:mcp_servers|"mcp_servers"|'mcp_servers')\s*\.\s*(?:inth|"inth"|'inth')\s*(?:\.|\])/u.test(
          lineNoCr
        );
      const exactInth =
        /^\s*\[\s*(?:mcp_servers|"mcp_servers"|'mcp_servers')\s*\.\s*(?:inth|"inth"|'inth')\s*\][ \t]*(?:#.*)?$/u.test(
          lineNoCr
        );
      const inthHttpHeaders =
        /^\s*\[\s*(?:mcp_servers|"mcp_servers"|'mcp_servers')\s*\.\s*(?:inth|"inth"|'inth')\s*\.\s*(?:http_headers|"http_headers"|'http_headers')\s*\][ \t]*(?:#.*)?$/u.test(
          lineNoCr
        );
      result.push({
        end: source.length,
        exactInth,
        inth,
        inthHttpHeaders,
        start: offset,
      });
    }
    quote = advanceQuoteState(lineNoCr, quote);
    offset += line.length + 1;
  }
  return result;
};

const simpleTomlEscape = (code: string): string | null => {
  switch (code) {
    case '"': {
      return '"';
    }
    case "\\": {
      return "\\";
    }
    case "b": {
      return "\b";
    }
    case "f": {
      return "\f";
    }
    case "n": {
      return "\n";
    }
    case "r": {
      return "\r";
    }
    case "t": {
      return "\t";
    }
    default: {
      return null;
    }
  }
};

const decodeUnicodeEscape = (
  text: string,
  start: number,
  length: number,
  limit: number
): DecodedEscape | null => {
  const end = start + length;
  if (end > limit) {
    return null;
  }
  const hex = text.slice(start, end);
  if (!/^[0-9A-Fa-f]+$/u.test(hex)) {
    return null;
  }
  const code = Number.parseInt(hex, 16);
  if (code > 0x10_ff_ff || (code >= 0xd8_00 && code <= 0xdf_ff)) {
    return null;
  }
  return { next: end, value: String.fromCodePoint(code) };
};

const skipMultilineLineBreak = (
  text: string,
  start: number,
  limit: number
): number => {
  let cursor = start;
  while (
    cursor < limit &&
    (text.charAt(cursor) === " " || text.charAt(cursor) === "\t")
  ) {
    cursor++;
  }
  if (
    cursor + 1 < limit &&
    text.charAt(cursor) === "\r" &&
    text.charAt(cursor + 1) === "\n"
  ) {
    cursor += 2;
  } else if (cursor < limit && text.charAt(cursor) === "\n") {
    cursor++;
  } else {
    return -1;
  }
  while (cursor < limit) {
    const char = text.charAt(cursor);
    if (char === " " || char === "\t" || char === "\n" || char === "\r") {
      cursor++;
    } else {
      break;
    }
  }
  return cursor;
};

const decodeTomlEscape = (
  text: string,
  backslashIndex: number,
  limit: number,
  multiline: boolean
): DecodedEscape | null => {
  if (backslashIndex + 1 >= limit) {
    return null;
  }
  const code = text.charAt(backslashIndex + 1);
  const simple = simpleTomlEscape(code);
  if (simple !== null) {
    return { next: backslashIndex + 2, value: simple };
  }
  if (code === "u") {
    return decodeUnicodeEscape(text, backslashIndex + 2, 4, limit);
  }
  if (code === "U") {
    return decodeUnicodeEscape(text, backslashIndex + 2, 8, limit);
  }
  if (
    multiline &&
    (code === " " || code === "\t" || code === "\n" || code === "\r")
  ) {
    const next = skipMultilineLineBreak(text, backslashIndex + 1, limit);
    return next === -1 ? null : { next, value: "" };
  }
  return null;
};

const stripLeadingNewline = (
  text: string,
  start: number,
  limit: number
): number => {
  if (
    start + 1 < limit &&
    text.charAt(start) === "\r" &&
    text.charAt(start + 1) === "\n"
  ) {
    return start + 2;
  }
  if (start < limit && text.charAt(start) === "\n") {
    return start + 1;
  }
  return start;
};

const scanMultilineBasicString = (
  text: string,
  start: number,
  limit: number
): ScannedTomlString | null => {
  let index = stripLeadingNewline(text, start + 3, limit);
  let value = "";
  while (index < limit) {
    const char = text.charAt(index);
    if (char === "\\") {
      const escaped = decodeTomlEscape(text, index, limit, true);
      if (!escaped) {
        return null;
      }
      value += escaped.value;
      index = escaped.next;
      continue;
    }
    if (
      char === '"' &&
      index + 3 <= limit &&
      text.slice(index, index + 3) === '"""'
    ) {
      let quotes = 3;
      while (index + quotes < limit && text.charAt(index + quotes) === '"') {
        quotes++;
      }
      if (quotes > 5) {
        return null;
      }
      if (quotes > 3) {
        value += '"'.repeat(quotes - 3);
      }
      return { end: index + quotes, value };
    }
    value += char;
    index++;
  }
  return null;
};

const scanMultilineLiteralString = (
  text: string,
  start: number,
  limit: number
): ScannedTomlString | null => {
  let index = stripLeadingNewline(text, start + 3, limit);
  let value = "";
  while (index < limit) {
    const char = text.charAt(index);
    if (
      char === "'" &&
      index + 3 <= limit &&
      text.slice(index, index + 3) === "'''"
    ) {
      let quotes = 3;
      while (index + quotes < limit && text.charAt(index + quotes) === "'") {
        quotes++;
      }
      if (quotes > 5) {
        return null;
      }
      if (quotes > 3) {
        value += "'".repeat(quotes - 3);
      }
      return { end: index + quotes, value };
    }
    value += char;
    index++;
  }
  return null;
};

const scanBasicString = (
  text: string,
  start: number,
  limit: number
): ScannedTomlString | null => {
  let index = start + 1;
  let value = "";
  while (index < limit) {
    const char = text.charAt(index);
    if (char === "\n" || char === "\r") {
      return null;
    }
    if (char === "\\") {
      const escaped = decodeTomlEscape(text, index, limit, false);
      if (!escaped) {
        return null;
      }
      value += escaped.value;
      index = escaped.next;
      continue;
    }
    if (char === '"') {
      return { end: index + 1, value };
    }
    value += char;
    index++;
  }
  return null;
};

const scanLiteralString = (
  text: string,
  start: number,
  limit: number
): ScannedTomlString | null => {
  let index = start + 1;
  while (index < limit) {
    const char = text.charAt(index);
    if (char === "\n" || char === "\r") {
      return null;
    }
    if (char === "'") {
      return { end: index + 1, value: text.slice(start + 1, index) };
    }
    index++;
  }
  return null;
};

const scanTomlString = (
  text: string,
  start: number,
  limit = text.length
): ScannedTomlString | null => {
  if (start >= limit) {
    return null;
  }
  const quote = text.charAt(start);
  if (quote === '"') {
    if (start + 3 <= limit && text.slice(start, start + 3) === '"""') {
      return scanMultilineBasicString(text, start, limit);
    }
    return scanBasicString(text, start, limit);
  }
  if (quote === "'") {
    if (start + 3 <= limit && text.slice(start, start + 3) === "'''") {
      return scanMultilineLiteralString(text, start, limit);
    }
    return scanLiteralString(text, start, limit);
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

const trailingOnLine = (
  source: string,
  offset: number,
  limit: number
): string => {
  let end = offset;
  while (end < limit) {
    const char = source.charAt(end);
    if (char === "\n" || char === "\r") {
      break;
    }
    end++;
  }
  return source.slice(offset, end);
};

const applyHeaderFilter = (
  filters: HeaderFilterValues,
  key: string,
  value: string | null
): void => {
  const lower = key.toLowerCase();
  if (lower === MCP_TOOLSETS_HEADER.toLowerCase()) {
    filters.toolsets = value;
  } else if (lower === MCP_OMIT_TOOLS_HEADER.toLowerCase()) {
    filters.omitTools = value;
  }
};

const extractHeaderFromAssignment = (
  source: string,
  sectionEnd: number,
  line: TomlSectionLine,
  startOffset: number
): HeaderAssignment | null => {
  const keyStart = skipInlineSpaces(line.content, startOffset);
  if (
    keyStart >= line.content.length ||
    line.content.charAt(keyStart) === "#"
  ) {
    return null;
  }
  const scannedKey = scanInlineKey(line.content, keyStart);
  if (!scannedKey) {
    return null;
  }
  const equalsIndex = skipInlineSpaces(line.content, scannedKey.end);
  if (line.content.charAt(equalsIndex) !== "=") {
    return null;
  }
  const valueOffset = skipInlineSpaces(line.content, equalsIndex + 1);
  const parsed = scanTomlString(source, line.start + valueOffset, sectionEnd);
  if (!parsed) {
    return null;
  }
  const trailing = trailingOnLine(source, parsed.end, sectionEnd);
  if (trailing && !/^[ \t]*(?:#.*)?$/u.test(trailing)) {
    return null;
  }
  return { key: scannedKey.key, value: parsed.value };
};

const readHttpHeadersSection = (
  source: string,
  section: Section,
  filters: HeaderFilterValues
): void => {
  let quote = "";
  const lines = sectionLines(source, section);
  for (let index = 1; index < lines.length; index++) {
    const line = lines[index];
    if (!line) {
      continue;
    }
    if (!quote) {
      const assignment = extractHeaderFromAssignment(
        source,
        section.end,
        line,
        0
      );
      if (assignment) {
        applyHeaderFilter(filters, assignment.key, assignment.value);
      }
    }
    quote = advanceQuoteState(line.content, quote);
  }
};

const readInthSectionMetadata = (
  source: string,
  section: Section,
  filters: HeaderFilterValues
): string => {
  let url = MCP_URL;
  let quote = "";
  const lines = sectionLines(source, section);
  for (let index = 1; index < lines.length; index++) {
    const line = lines[index];
    if (!line) {
      continue;
    }
    if (!quote) {
      const urlMatch = URL_LINE_PATTERN.exec(line.content);
      if (urlMatch?.[1] !== undefined) {
        const parsed = scanTomlString(
          source,
          line.start + urlMatch[1].length,
          section.end
        );
        if (parsed) {
          const trailing = trailingOnLine(source, parsed.end, section.end);
          if (
            (!trailing || /^[ \t]*(?:#.*)?$/u.test(trailing)) &&
            isInthMcpUrl(parsed.value)
          ) {
            url = parsed.value;
          }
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
            applyHeaderFilter(filters, entry.key, entry.value);
          }
        }
      }
      const dottedMatch =
        /^([ \t]*(?:http_headers|"http_headers"|'http_headers')[ \t]*\.[ \t]*)/u.exec(
          line.content
        );
      if (dottedMatch?.[1] !== undefined) {
        const assignment = extractHeaderFromAssignment(
          source,
          section.end,
          line,
          dottedMatch[1].length
        );
        if (assignment) {
          applyHeaderFilter(filters, assignment.key, assignment.value);
        }
      }
    }
    quote = advanceQuoteState(line.content, quote);
  }
  return url;
};

const extractTomlMetadata = (source: string): TomlMetadata => {
  const allSections = sections(source);
  const inthSection = allSections.find((section) => section.exactInth);
  const httpHeadersSection = allSections.find(
    (section) => section.inthHttpHeaders
  );
  const filters: HeaderFilterValues = {
    omitTools: null,
    toolsets: null,
  };
  const url = inthSection
    ? readInthSectionMetadata(source, inthSection, filters)
    : MCP_URL;
  if (httpHeadersSection) {
    readHttpHeadersSection(source, httpHeadersSection, filters);
  }
  const fromUrl = parseInthMcpUrlQuery(url);
  const toolsets = fromUrl.hasToolsetsParam
    ? fromUrl.options.toolsets
    : splitList(filters.toolsets);
  const omitTools = fromUrl.hasOmitToolsParam
    ? fromUrl.options.omitTools
    : splitList(filters.omitTools);
  const result: TomlMetadata = { url };
  if (toolsets) {
    result.toolsets = toolsets;
  }
  if (omitTools) {
    result.omitTools = omitTools;
  }
  return result;
};

const buildUrlResetEdit = (
  source: string,
  sectionEnd: number,
  valueStart: number
): TextEdit | null => {
  const parsed = scanTomlString(source, valueStart, sectionEnd);
  if (!parsed) {
    throw new CliError("config_conflict", LAYOUT_CONFLICT_MESSAGE);
  }
  const trailing = trailingOnLine(source, parsed.end, sectionEnd);
  if (
    (trailing && !/^[ \t]*(?:#.*)?$/u.test(trailing)) ||
    !isInthMcpUrl(parsed.value)
  ) {
    throw new CliError("config_conflict", LAYOUT_CONFLICT_MESSAGE);
  }
  if (parsed.value === MCP_URL) {
    return null;
  }
  return {
    end: parsed.end,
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

const applyTextEdits = (source: string, edits: TextEdit[]): string => {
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

const findEditableInthSections = (source: string): EditableInthSections => {
  const allSections = sections(source);
  const exactSections = allSections.filter((section) => section.exactInth);
  const httpHeadersSections = allSections.filter(
    (section) => section.inthHttpHeaders
  );
  const [inthSection] = exactSections;
  if (
    !inthSection ||
    exactSections.length !== 1 ||
    httpHeadersSections.length > 1
  ) {
    throw new CliError("config_conflict", LAYOUT_CONFLICT_MESSAGE);
  }
  return {
    httpHeadersSection: httpHeadersSections[0] ?? null,
    inthSection,
  };
};

const lineEndAfter = (
  source: string,
  offset: number,
  limit: number
): number => {
  const newline = source.indexOf("\n", offset);
  return newline === -1 || newline >= limit ? limit : newline + 1;
};

const lineEndingIn = (
  source: string,
  lineStart: number,
  lineEnd: number
): string => {
  const raw = source.slice(lineStart, lineEnd);
  if (raw.endsWith("\r\n")) {
    return "\r\n";
  }
  return raw.endsWith("\n") ? "\n" : "";
};

const scanSubtableManagedEntry = (
  source: string,
  sectionEnd: number,
  line: TomlSectionLine,
  indent: string,
  valueOffset: number
): SubtableManagedEntry => {
  const valueStart = line.start + valueOffset;
  const parsed = scanTomlString(source, valueStart, sectionEnd);
  if (!parsed) {
    throw new CliError("config_conflict", LAYOUT_CONFLICT_MESSAGE);
  }
  const trailing = trailingOnLine(source, parsed.end, sectionEnd);
  if (trailing && !/^[ \t]*(?:#.*)?$/u.test(trailing)) {
    throw new CliError("config_conflict", LAYOUT_CONFLICT_MESSAGE);
  }
  const spanEnd = lineEndAfter(source, parsed.end, sectionEnd);
  return {
    ending: lineEndingIn(source, parsed.end, spanEnd),
    indent,
    spanEnd,
    spanStart: line.start,
    trailing,
    value: parsed.value,
    valueEnd: parsed.end,
    valueStart,
  };
};

const parseSubtableLine = (
  source: string,
  sectionEnd: number,
  line: TomlSectionLine,
  parsed: ParsedSubtableHeaders
): void => {
  const keyStart = skipInlineSpaces(line.content, 0);
  if (keyStart >= line.content.length) {
    return;
  }
  if (line.content.charAt(keyStart) === "#") {
    parsed.hasComments = true;
    return;
  }
  const scannedKey = scanInlineKey(line.content, keyStart);
  if (!scannedKey) {
    throw new CliError("config_conflict", LAYOUT_CONFLICT_MESSAGE);
  }
  const equalsIndex = skipInlineSpaces(line.content, scannedKey.end);
  if (line.content.charAt(equalsIndex) !== "=") {
    throw new CliError("config_conflict", LAYOUT_CONFLICT_MESSAGE);
  }
  const lower = scannedKey.key.toLowerCase();
  const isToolsets = lower === MCP_TOOLSETS_HEADER.toLowerCase();
  const isOmitTools = lower === MCP_OMIT_TOOLS_HEADER.toLowerCase();
  if (!isToolsets && !isOmitTools) {
    parsed.hasCustomKeys = true;
    return;
  }
  if ((isToolsets && parsed.toolsets) || (isOmitTools && parsed.omitTools)) {
    throw new CliError("config_conflict", LAYOUT_CONFLICT_MESSAGE);
  }
  const valueOffset = skipInlineSpaces(line.content, equalsIndex + 1);
  const entry = scanSubtableManagedEntry(
    source,
    sectionEnd,
    line,
    line.content.slice(0, keyStart),
    valueOffset
  );
  if (entry.trailing.includes("#")) {
    parsed.hasComments = true;
  }
  if (isToolsets) {
    parsed.toolsets = entry;
  } else {
    parsed.omitTools = entry;
  }
};

const parseSubtableHeaders = (
  source: string,
  section: Section
): ParsedSubtableHeaders => {
  const lines = sectionLines(source, section);
  const headerLine = lines[0]?.content ?? "";
  const headerClose = headerLine.lastIndexOf("]");
  const headerHasComment =
    headerClose !== -1 && headerLine.slice(headerClose + 1).includes("#");
  const parsed: ParsedSubtableHeaders = {
    hasComments: headerHasComment,
    hasCustomKeys: false,
    omitTools: null,
    toolsets: null,
  };
  let quote = "";
  for (let index = 1; index < lines.length; index++) {
    const line = lines[index];
    if (!line) {
      continue;
    }
    if (!quote) {
      parseSubtableLine(source, section.end, line, parsed);
    }
    quote = advanceQuoteState(line.content, quote);
  }
  return parsed;
};

const buildRemoveSubtableEdit = (
  source: string,
  section: Section
): TextEdit => {
  const block = source.slice(section.start, section.end);
  const suffix = /(?:\r?\n[ \t]*(?:#[^\n]*)?)*$/u.exec(block)?.[0] ?? "";
  const trailing = suffix.includes("#")
    ? suffix.replace(/^(?:\r?\n)+/u, "")
    : "";
  let { start } = section;
  if (!trailing && section.end === source.length) {
    const before = source.slice(0, section.start);
    const blankMatch = /(?:\r?\n[ \t]*)+$/u.exec(before);
    if (blankMatch && before.length > blankMatch[0].length) {
      const firstBreak = /^\r?\n/u.exec(blankMatch[0])?.[0] ?? "";
      start = section.start - blankMatch[0].length + firstBreak.length;
    }
  }
  return {
    end: section.end,
    replacement: trailing,
    start,
  };
};

const applySubtableManagedKey = (
  entry: SubtableManagedEntry | null,
  headerName: string,
  desired: string | null,
  sectionStart: number,
  edits: TextEdit[],
  linesToAdd: string[]
): void => {
  if (entry) {
    if (desired === null) {
      const replacement = entry.trailing.trim()
        ? `${entry.indent}${entry.trailing.trim()}${entry.ending}`
        : "";
      edits.push({
        end: entry.spanEnd - sectionStart,
        replacement,
        start: entry.spanStart - sectionStart,
      });
    } else if (entry.value !== desired) {
      edits.push({
        end: entry.valueEnd - sectionStart,
        replacement: JSON.stringify(desired),
        start: entry.valueStart - sectionStart,
      });
    }
    return;
  }
  if (desired !== null) {
    linesToAdd.push(`"${headerName}" = ${JSON.stringify(desired)}`);
  }
};

const buildHttpHeadersSubtableEdit = (
  source: string,
  section: Section,
  headers: McpTomlHeaders,
  newline: string
): TextEdit | null => {
  const parsed = parseSubtableHeaders(source, section);
  if (
    !parsed.hasCustomKeys &&
    !parsed.hasComments &&
    !headers.toolsets &&
    !headers.omitTools &&
    (parsed.toolsets || parsed.omitTools)
  ) {
    return buildRemoveSubtableEdit(source, section);
  }
  const entryEdits: TextEdit[] = [];
  const linesToAdd: string[] = [];
  applySubtableManagedKey(
    parsed.toolsets,
    MCP_TOOLSETS_HEADER,
    headers.toolsets,
    section.start,
    entryEdits,
    linesToAdd
  );
  applySubtableManagedKey(
    parsed.omitTools,
    MCP_OMIT_TOOLS_HEADER,
    headers.omitTools,
    section.start,
    entryEdits,
    linesToAdd
  );
  if (entryEdits.length === 0 && linesToAdd.length === 0) {
    return null;
  }
  const block = source.slice(section.start, section.end);
  let nextBlock = applyTextEdits(block, entryEdits);
  if (linesToAdd.length > 0) {
    const suffix = /(?:\r?\n[ \t]*(?:#[^\n]*)?)*$/u.exec(nextBlock)?.[0] ?? "";
    const insertAt = nextBlock.length - suffix.length;
    nextBlock = `${nextBlock.slice(0, insertAt)}${newline}${linesToAdd.join(newline)}${suffix ? "" : newline}${nextBlock.slice(insertAt)}`;
  }
  return nextBlock === block
    ? null
    : {
        end: section.end,
        replacement: nextBlock,
        start: section.start,
      };
};

interface InthSectionScanState {
  edits: TextEdit[];
  foundHeaders: boolean;
  foundUrl: boolean;
}

const scanInthSectionLine = (
  source: string,
  inthSection: Section,
  hasSubtable: boolean,
  line: TomlSectionLine,
  headers: McpTomlHeaders,
  state: InthSectionScanState
): void => {
  if (
    /^[ \t]*(?:http_headers|"http_headers"|'http_headers')[ \t]*\./u.test(
      line.content
    )
  ) {
    throw new CliError("config_conflict", LAYOUT_CONFLICT_MESSAGE);
  }
  const urlMatch = URL_LINE_PATTERN.exec(line.content);
  if (urlMatch?.[1] !== undefined) {
    if (state.foundUrl) {
      throw new CliError("config_conflict", LAYOUT_CONFLICT_MESSAGE);
    }
    state.foundUrl = true;
    const urlEdit = buildUrlResetEdit(
      source,
      inthSection.end,
      line.start + urlMatch[1].length
    );
    if (urlEdit) {
      state.edits.push(urlEdit);
    }
  }
  const headerMatch =
    /^([ \t]*)(?:http_headers|"http_headers"|'http_headers')[ \t]*=[ \t]*(.*)$/u.exec(
      line.content
    );
  if (headerMatch?.[1] !== undefined && headerMatch[2] !== undefined) {
    if (state.foundHeaders || hasSubtable) {
      throw new CliError("config_conflict", LAYOUT_CONFLICT_MESSAGE);
    }
    state.foundHeaders = true;
    const headerEdit = buildHeaderUpdateEdit(
      line,
      headerMatch[1],
      headerMatch[2],
      headers
    );
    if (headerEdit) {
      state.edits.push(headerEdit);
    }
  }
};

const updateTomlInthSection = (
  source: string,
  headers: McpTomlHeaders
): string => {
  const { httpHeadersSection, inthSection } = findEditableInthSections(source);
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = sectionLines(source, inthSection);
  const state: InthSectionScanState = {
    edits: [],
    foundHeaders: false,
    foundUrl: false,
  };
  let quote = "";
  for (let index = 1; index < lines.length; index++) {
    const line = lines[index];
    if (!line) {
      continue;
    }
    if (!quote) {
      scanInthSectionLine(
        source,
        inthSection,
        Boolean(httpHeadersSection),
        line,
        headers,
        state
      );
    }
    quote = advanceQuoteState(line.content, quote);
  }
  if (!state.foundUrl) {
    throw new CliError("config_conflict", LAYOUT_CONFLICT_MESSAGE);
  }
  if (httpHeadersSection) {
    const subtableEdit = buildHttpHeadersSubtableEdit(
      source,
      httpHeadersSection,
      headers,
      newline
    );
    if (subtableEdit) {
      state.edits.push(subtableEdit);
    }
  } else if (!state.foundHeaders) {
    const appendEdit = buildAppendHeadersEdit(
      source,
      inthSection,
      headers,
      newline
    );
    if (appendEdit) {
      state.edits.push(appendEdit);
    }
  }
  return applyTextEdits(source, state.edits);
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
