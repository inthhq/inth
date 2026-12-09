// Verifies SwiftPM 6.4 CycloneDX 1.7 SBOMs for the shipped Swift SDK products.
// Apple's local Xcode toolchain skips built-in schema validation when
// SwiftPM_SBOMModel.bundle is absent, so CI validates each generated SBOM
// against the official CycloneDX 1.7 JSON Schema and checks that every shipped
// product is present with required scope while zero test targets leak in.
import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import path from "node:path";
import { domainToASCII, fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import AjvModule from "ajv";
import type { ErrorObject, ValidateFunction } from "ajv";
import addFormatsModule from "ajv-formats";

const SCHEMA_DIR = fileURLToPath(
  new URL("schemas/cyclonedx-1.7", import.meta.url)
);

const SUPPORTING_SCHEMAS = [
  "cryptography-defs.schema.json",
  "jsf-0.82.schema.json",
  "spdx.schema.json",
] as const;

const BOM_SCHEMA_FILE = "bom-1.7.schema.json";

const UCSCHAR =
  "\\u00A0-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFEF" +
  "\\u{10000}-\\u{1FFFD}\\u{20000}-\\u{2FFFD}\\u{30000}-\\u{3FFFD}" +
  "\\u{40000}-\\u{4FFFD}\\u{50000}-\\u{5FFFD}\\u{60000}-\\u{6FFFD}" +
  "\\u{70000}-\\u{7FFFD}\\u{80000}-\\u{8FFFD}\\u{90000}-\\u{9FFFD}" +
  "\\u{A0000}-\\u{AFFFD}\\u{B0000}-\\u{BFFFD}\\u{C0000}-\\u{CFFFD}" +
  "\\u{D0000}-\\u{DFFFD}\\u{E1000}-\\u{EFFFD}";
const IDN_NON_ASCII =
  "\\u00A1-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFEF" +
  "\\u{10000}-\\u{1FFFD}\\u{20000}-\\u{2FFFD}\\u{30000}-\\u{3FFFD}" +
  "\\u{40000}-\\u{4FFFD}\\u{50000}-\\u{5FFFD}\\u{60000}-\\u{6FFFD}" +
  "\\u{70000}-\\u{7FFFD}\\u{80000}-\\u{8FFFD}\\u{90000}-\\u{9FFFD}" +
  "\\u{A0000}-\\u{AFFFD}\\u{B0000}-\\u{BFFFD}\\u{C0000}-\\u{CFFFD}" +
  "\\u{D0000}-\\u{DFFFD}\\u{E1000}-\\u{EFFFD}";
const IPRIVATE = "\\uE000-\\uF8FF\\u{F0000}-\\u{FFFFD}\\u{100000}-\\u{10FFFD}";
const IUNRESERVED_CHARS = `A-Za-z0-9\\-._~${UCSCHAR}`;
const SUB_DELIM_CHARS = "!$&'()*+,;=";
const PCT_ENCODED = "%[0-9A-Fa-f]{2}";

const SCHEME_PREFIX_RE = /^[A-Za-z][A-Za-z0-9+\-.]*:/u;
const IP_VFUTURE_RE = /^v[0-9A-Fa-f]+\.[A-Za-z0-9\-._~!$&'()*+,;=:]+$/iu;
const IPV6_CHARS_RE = /^[0-9A-Fa-f:.]+$/u;
const IPV4_RE =
  /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/u;
const PORT_RE = /^\d*$/u;
const CONTROL_CHAR_RE = /\p{Cc}/u;
const WHITESPACE_RE = /\s/u;
const ASCII_DOMAIN_LABEL_RE =
  /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/u;

const IUSERINFO_RE = new RegExp(
  `^(?:[${IUNRESERVED_CHARS}${SUB_DELIM_CHARS}:]|${PCT_ENCODED})*$`,
  "u"
);
const IREG_NAME_RE = new RegExp(
  `^(?:[${IUNRESERVED_CHARS}${SUB_DELIM_CHARS}]|${PCT_ENCODED})*$`,
  "u"
);
const IPATH_RE = new RegExp(
  `^(?:[${IUNRESERVED_CHARS}${SUB_DELIM_CHARS}:@/]|${PCT_ENCODED})*$`,
  "u"
);
const IQUERY_RE = new RegExp(
  `^(?:[${IUNRESERVED_CHARS}${SUB_DELIM_CHARS}${IPRIVATE}:@/?]|${PCT_ENCODED})*$`,
  "u"
);
const IFRAGMENT_RE = new RegExp(
  `^(?:[${IUNRESERVED_CHARS}${SUB_DELIM_CHARS}:@/?]|${PCT_ENCODED})*$`,
  "u"
);
const IDN_EMAIL_ATOM_RE = new RegExp(
  `^[A-Za-z0-9!#$%&'*+\\-/=?^_\`{|}~${IDN_NON_ASCII}]+$`,
  "u"
);
const IDN_EMAIL_QUOTED_CONTENT_RE = new RegExp(
  `^(?:[\\u0020-\\u0021\\u0023-\\u005B\\u005D-\\u007E${IDN_NON_ASCII}]|\\\\[\\u0020-\\u007E])*$`,
  "u"
);

export interface SwiftManifestTargets {
  shippedProducts: string[];
  testTargets: string[];
}

export interface SwiftDumpPackageProduct {
  name?: string;
  targets?: string[];
  type?: {
    library?: string[];
  };
}

export interface SwiftDumpPackageTarget {
  name?: string;
  type?: string;
}

export interface SwiftDumpPackage {
  name?: string;
  products?: SwiftDumpPackageProduct[];
  targets?: SwiftDumpPackageTarget[];
}

export interface CycloneDxProperty {
  name?: string;
  value?: string;
}

export interface CycloneDxCommit {
  uid?: string;
  url?: string;
}

export interface CycloneDxPedigree {
  ancestors?: CycloneDxComponent[];
  commits?: CycloneDxCommit[];
  descendants?: CycloneDxComponent[];
  notes?: string;
  variants?: CycloneDxComponent[];
}

export interface CycloneDxComponent {
  "bom-ref"?: string;
  components?: CycloneDxComponent[];
  name?: string;
  pedigree?: CycloneDxPedigree;
  properties?: CycloneDxProperty[];
  purl?: string;
  scope?: string;
  type?: string;
  version?: string;
}

export interface CycloneDxDependency {
  dependsOn?: string[];
  provides?: string[];
  ref?: string;
}

export interface CycloneDxContact {
  email?: string;
  name?: string;
}

export interface CycloneDxLegacyTool {
  name?: string;
  vendor?: string;
  version?: string;
}

export interface CycloneDxToolsObject {
  components?: CycloneDxComponent[];
}

export interface CycloneDxMetadata {
  authors?: CycloneDxContact[];
  component?: CycloneDxComponent;
  timestamp?: string;
  tools?: CycloneDxToolsObject | CycloneDxLegacyTool[];
}

export interface CycloneDxFormula {
  "bom-ref"?: string;
  components?: CycloneDxComponent[];
}

export interface CycloneDxAnnotation {
  annotator?: {
    component?: CycloneDxComponent;
  };
  "bom-ref"?: string;
  subjects?: string[];
  text?: string;
  timestamp?: string;
}

export interface CycloneDxDeclarations {
  targets?: {
    components?: CycloneDxComponent[];
  };
}

export interface CycloneDxVulnerability {
  id?: string;
  tools?: CycloneDxToolsObject | CycloneDxLegacyTool[];
}

export interface CycloneDxDocument {
  $schema?: string;
  annotations?: CycloneDxAnnotation[];
  bomFormat?: string;
  components?: CycloneDxComponent[];
  declarations?: CycloneDxDeclarations;
  dependencies?: CycloneDxDependency[];
  formulation?: CycloneDxFormula[];
  metadata?: CycloneDxMetadata;
  serialNumber?: string;
  specVersion?: string;
  version?: number;
  vulnerabilities?: CycloneDxVulnerability[];
}

export interface VerifyDocumentOptions {
  expectedProduct: string;
  forbiddenTestTargets: readonly string[];
}

export interface VerifyDirectoryOptions {
  forbiddenTestTargets: readonly string[];
  sbomDir: string;
  shippedProducts: readonly string[];
}

export interface VerifyDirectoryResult {
  checkedFiles: string[];
  problems: string[];
}

interface ScannedSwiftToken {
  endIndex: number;
  text: string;
}

const scanSwiftStringLiteral = (
  source: string,
  startIndex: number
): ScannedSwiftToken => {
  const isMultiline = source.startsWith('"""', startIndex);
  const delimiter = isMultiline ? '"""' : '"';
  let index = startIndex + delimiter.length;
  let text = delimiter;

  while (index < source.length) {
    if (isMultiline && source.startsWith('"""', index)) {
      return { endIndex: index + 3, text: `${text}"""` };
    }
    const current = source[index] ?? "";
    if (current === "\\" && index + 1 < source.length) {
      text += source.slice(index, index + 2);
      index += 2;
      continue;
    }
    text += current;
    index += 1;
    if (!isMultiline && (current === '"' || current === "\n")) {
      return { endIndex: index, text };
    }
  }

  return { endIndex: index, text };
};

const scanSwiftBlockComment = (
  source: string,
  startIndex: number
): ScannedSwiftToken => {
  let index = startIndex + 2;
  let depth = 1;
  let text = "  ";

  while (index < source.length && depth > 0) {
    const ch = source[index] ?? "";
    const next = source[index + 1] ?? "";
    if (ch === "/" && next === "*") {
      depth += 1;
      text += "  ";
      index += 2;
    } else if (ch === "*" && next === "/") {
      depth -= 1;
      text += "  ";
      index += 2;
    } else {
      text += ch === "\n" ? "\n" : " ";
      index += 1;
    }
  }

  return { endIndex: index, text };
};

const stripSwiftComments = (source: string): string => {
  let result = "";
  let index = 0;

  while (index < source.length) {
    const ch = source[index] ?? "";
    const next = source[index + 1] ?? "";

    if (ch === "/" && next === "/") {
      index += 2;
      while (index < source.length && source[index] !== "\n") {
        index += 1;
      }
      continue;
    }

    if (ch === "/" && next === "*") {
      const comment = scanSwiftBlockComment(source, index);
      result += comment.text;
      index = comment.endIndex;
      continue;
    }

    if (ch === '"') {
      const literal = scanSwiftStringLiteral(source, index);
      result += literal.text;
      index = literal.endIndex;
      continue;
    }

    result += ch;
    index += 1;
  }

  return result;
};

/** Extracts shipped `.library` products and `.testTarget` names from `Package.swift` source. */
export const parseSwiftManifest = (
  manifestSource: string
): SwiftManifestTargets => {
  const uncommented = stripSwiftComments(manifestSource);
  const shippedProducts = [
    ...uncommented.matchAll(/\.library\(\s*name:\s*"(?<name>[^"]+)"/gu),
  ]
    .map((match) => match.groups?.name ?? "")
    .filter(Boolean);
  const testTargets = [
    ...uncommented.matchAll(/\.testTarget\(\s*name:\s*"(?<name>[^"]+)"/gu),
  ]
    .map((match) => match.groups?.name ?? "")
    .filter(Boolean);
  return { shippedProducts, testTargets };
};

/** Extracts shipped library products and test targets from `swift package dump-package` JSON. */
export const parseSwiftDumpPackage = (
  manifestJson: string
): SwiftManifestTargets => {
  // SAFETY: `swift package dump-package` emits a JSON object with `products` and `targets` arrays, checked immediately below.
  const parsed = JSON.parse(manifestJson) as SwiftDumpPackage;
  if (!Array.isArray(parsed?.products) || !Array.isArray(parsed?.targets)) {
    throw new TypeError(
      "Invalid Swift package dump JSON: expected `products` and `targets` arrays"
    );
  }
  const shippedProducts = parsed.products
    .filter(
      (product) => Array.isArray(product.type?.library) && Boolean(product.name)
    )
    .map((product) => product.name ?? "");
  const testTargets = parsed.targets
    .filter((target) => target.type === "test" && Boolean(target.name))
    .map((target) => target.name ?? "");
  return { shippedProducts, testTargets };
};

const isValidIpLiteral = (literal: string): boolean => {
  if (IP_VFUTURE_RE.test(literal)) {
    return true;
  }
  if (!IPV6_CHARS_RE.test(literal) || !literal.includes(":")) {
    return false;
  }
  try {
    const url = new URL(`http://[${literal}]`);
    return url.hostname.startsWith("[") && url.hostname.endsWith("]");
  } catch {
    return false;
  }
};

const isValidIriAuthority = (authority: string): boolean => {
  const atIndex = authority.indexOf("@");
  let hostPort = authority;
  if (atIndex !== -1) {
    if (authority.includes("@", atIndex + 1)) {
      return false;
    }
    const userinfo = authority.slice(0, atIndex);
    if (!IUSERINFO_RE.test(userinfo)) {
      return false;
    }
    hostPort = authority.slice(atIndex + 1);
  }

  if (hostPort.startsWith("[")) {
    const closeBracket = hostPort.indexOf("]");
    if (closeBracket === -1) {
      return false;
    }
    const literal = hostPort.slice(1, closeBracket);
    if (!isValidIpLiteral(literal)) {
      return false;
    }
    const remainder = hostPort.slice(closeBracket + 1);
    return (
      remainder.length === 0 ||
      (remainder.startsWith(":") && PORT_RE.test(remainder.slice(1)))
    );
  }

  if (hostPort.includes("[") || hostPort.includes("]")) {
    return false;
  }

  const colonIndex = hostPort.indexOf(":");
  if (colonIndex !== -1) {
    if (hostPort.includes(":", colonIndex + 1)) {
      return false;
    }
    const host = hostPort.slice(0, colonIndex);
    const port = hostPort.slice(colonIndex + 1);
    return IREG_NAME_RE.test(host) && PORT_RE.test(port);
  }

  return IREG_NAME_RE.test(hostPort);
};

/** Validates RFC 3987 `iri-reference` syntax (relative and internationalized IRIs). */
const isValidIriReference = (value: string): boolean => {
  if (CONTROL_CHAR_RE.test(value) || WHITESPACE_RE.test(value)) {
    return false;
  }

  const hashIndex = value.indexOf("#");
  if (hashIndex !== -1) {
    const fragment = value.slice(hashIndex + 1);
    if (!IFRAGMENT_RE.test(fragment)) {
      return false;
    }
  }
  const withoutFragment = hashIndex === -1 ? value : value.slice(0, hashIndex);

  const queryIndex = withoutFragment.indexOf("?");
  if (queryIndex !== -1) {
    const query = withoutFragment.slice(queryIndex + 1);
    if (!IQUERY_RE.test(query)) {
      return false;
    }
  }
  const hierPart =
    queryIndex === -1 ? withoutFragment : withoutFragment.slice(0, queryIndex);

  const schemeMatch = SCHEME_PREFIX_RE.exec(hierPart);
  let rest = hierPart;
  if (schemeMatch) {
    rest = hierPart.slice(schemeMatch[0].length);
  } else if (!rest.startsWith("//") && !rest.startsWith("/")) {
    const firstSlash = rest.indexOf("/");
    const firstSegment = firstSlash === -1 ? rest : rest.slice(0, firstSlash);
    if (firstSegment.includes(":")) {
      return false;
    }
  }

  if (rest.startsWith("//")) {
    const afterSlashes = rest.slice(2);
    const pathStart = afterSlashes.indexOf("/");
    const authority =
      pathStart === -1 ? afterSlashes : afterSlashes.slice(0, pathStart);
    const iriPath = pathStart === -1 ? "" : afterSlashes.slice(pathStart);
    return isValidIriAuthority(authority) && IPATH_RE.test(iriPath);
  }

  return IPATH_RE.test(rest);
};

const isValidIdnDomain = (domain: string): boolean => {
  if (domain.startsWith("[") && domain.endsWith("]")) {
    const literal = domain.slice(1, -1);
    if (IPV4_RE.test(literal)) {
      return true;
    }
    if (literal.toLowerCase().startsWith("ipv6:")) {
      return isValidIpLiteral(literal.slice(5));
    }
    return false;
  }

  if (
    WHITESPACE_RE.test(domain) ||
    domain.startsWith(".") ||
    domain.endsWith(".") ||
    domain.includes("..")
  ) {
    return false;
  }

  const asciiDomain = domainToASCII(domain);
  if (!asciiDomain || asciiDomain.length > 253) {
    return false;
  }

  const labels = asciiDomain.split(".");
  return (
    labels.length > 0 &&
    labels.every((label) => ASCII_DOMAIN_LABEL_RE.test(label))
  );
};

/** Validates RFC 6531 `idn-email` (SMTPUTF8 mailbox) syntax. */
const isValidIdnEmail = (value: string): boolean => {
  if (value.length === 0 || CONTROL_CHAR_RE.test(value)) {
    return false;
  }

  const atIndex = value.lastIndexOf("@");
  if (atIndex <= 0 || atIndex === value.length - 1) {
    return false;
  }

  const localPart = value.slice(0, atIndex);
  const domain = value.slice(atIndex + 1);

  if (
    localPart.length >= 2 &&
    localPart.startsWith('"') &&
    localPart.endsWith('"')
  ) {
    if (!IDN_EMAIL_QUOTED_CONTENT_RE.test(localPart.slice(1, -1))) {
      return false;
    }
  } else {
    if (WHITESPACE_RE.test(localPart)) {
      return false;
    }
    const atoms = localPart.split(".");
    if (
      atoms.some((atom) => atom.length === 0 || !IDN_EMAIL_ATOM_RE.test(atom))
    ) {
      return false;
    }
  }

  return isValidIdnDomain(domain);
};

let cachedValidator: ValidateFunction | undefined;

const getCycloneDx17Validator = (): ValidateFunction => {
  if (cachedValidator) {
    return cachedValidator;
  }
  const AjvCtor =
    "default" in AjvModule && AjvModule.default ? AjvModule.default : AjvModule;
  const addFormatsFn =
    "default" in addFormatsModule && addFormatsModule.default
      ? addFormatsModule.default
      : addFormatsModule;

  // SAFETY: CJS default-interop resolution yields the Ajv constructor.
  const ajv = new (AjvCtor as typeof AjvModule.default)({
    allErrors: true,
    strict: false,
  });
  // SAFETY: CJS default-interop resolution yields the ajv-formats registrar.
  (addFormatsFn as typeof addFormatsModule.default)(ajv);
  // CycloneDX 1.7 uses RFC 3987 iri-reference and RFC 6531 idn-email formats.
  ajv.addFormat("iri-reference", isValidIriReference);
  ajv.addFormat("idn-email", isValidIdnEmail);

  for (const file of SUPPORTING_SCHEMAS) {
    // SAFETY: Vendored CycloneDX supporting schema JSON is a valid JSON Schema object.
    const schema = JSON.parse(
      readFileSync(path.join(SCHEMA_DIR, file), "utf-8")
    ) as Record<string, string>;
    ajv.addSchema(schema, file);
  }

  // SAFETY: Vendored CycloneDX 1.7 root schema JSON is a valid JSON Schema object.
  const bomSchema = JSON.parse(
    readFileSync(path.join(SCHEMA_DIR, BOM_SCHEMA_FILE), "utf-8")
  ) as Record<string, string>;
  cachedValidator = ajv.compile(bomSchema);
  return cachedValidator;
};

const formatAjvError = (error: ErrorObject): string => {
  const location = error.instancePath || "/";
  return `schema ${location}: ${error.message ?? error.keyword}`;
};

/** Validates a parsed JSON value against the official CycloneDX 1.7 JSON Schema. */
export const validateCycloneDx17Schema = (
  document: CycloneDxDocument
): string[] => {
  const validate = getCycloneDx17Validator();
  if (validate(document)) {
    return [];
  }
  return (validate.errors ?? []).map(formatAjvError);
};

const isForbiddenTargetIdentifier = (
  value: string,
  forbiddenSet: ReadonlySet<string>
): boolean => {
  if (forbiddenSet.has(value)) {
    return true;
  }
  const colonIndex = value.lastIndexOf(":");
  if (colonIndex !== -1) {
    const suffix = value.slice(colonIndex + 1);
    if (forbiddenSet.has(suffix)) {
      return true;
    }
    const atIndex = suffix.indexOf("@");
    if (atIndex !== -1 && forbiddenSet.has(suffix.slice(0, atIndex))) {
      return true;
    }
  }
  return false;
};

const collectComponentProblems = (
  component: CycloneDxComponent,
  location: string,
  forbiddenSet: ReadonlySet<string>
): string[] => {
  const problems: string[] = [];
  const label = component.name ?? component["bom-ref"] ?? location;

  if (component.scope === "excluded") {
    problems.push(
      `${location} (${label}) has scope "excluded"; consumer SBOMs must not include excluded or test components`
    );
  }
  if (
    component.name &&
    isForbiddenTargetIdentifier(component.name, forbiddenSet)
  ) {
    problems.push(
      `${location} includes forbidden test target "${component.name}"`
    );
  }
  if (
    component["bom-ref"] &&
    isForbiddenTargetIdentifier(component["bom-ref"], forbiddenSet)
  ) {
    problems.push(
      `${location} references forbidden test target bom-ref "${component["bom-ref"]}"`
    );
  }
  if (
    component.purl &&
    isForbiddenTargetIdentifier(component.purl, forbiddenSet)
  ) {
    problems.push(
      `${location} references forbidden test target purl "${component.purl}"`
    );
  }

  const nestedGroups: [string, readonly CycloneDxComponent[] | undefined][] = [
    ["components", component.components],
    ["pedigree.ancestors", component.pedigree?.ancestors],
    ["pedigree.descendants", component.pedigree?.descendants],
    ["pedigree.variants", component.pedigree?.variants],
  ];
  for (const [field, items] of nestedGroups) {
    for (const [index, nested] of (items ?? []).entries()) {
      problems.push(
        ...collectComponentProblems(
          nested,
          `${location}.${field}[${index}]`,
          forbiddenSet
        )
      );
    }
  }

  return problems;
};

const collectComponentListProblems = (
  components: readonly CycloneDxComponent[] | undefined,
  locationPrefix: string,
  forbiddenSet: ReadonlySet<string>
): string[] => {
  if (!components) {
    return [];
  }
  const problems: string[] = [];
  for (const [index, component] of components.entries()) {
    problems.push(
      ...collectComponentProblems(
        component,
        `${locationPrefix}[${index}]`,
        forbiddenSet
      )
    );
  }
  return problems;
};

const collectPrimaryComponentProblems = (
  primary: CycloneDxComponent | undefined,
  expectedProduct: string
): string[] => {
  if (!primary) {
    return [
      `missing metadata.component for expected shipped product "${expectedProduct}"`,
    ];
  }
  const problems: string[] = [];
  if (primary.name !== expectedProduct) {
    problems.push(
      `metadata.component.name is ${JSON.stringify(primary.name)}, expected "${expectedProduct}"`
    );
  }
  if (primary.scope !== "required") {
    problems.push(
      `metadata.component.scope for "${expectedProduct}" is ${JSON.stringify(primary.scope)}, expected "required"`
    );
  }
  if (primary.type !== "library") {
    problems.push(
      `metadata.component.type for "${expectedProduct}" is ${JSON.stringify(primary.type)}, expected "library"`
    );
  }
  return problems;
};

// Check every CycloneDX 1.7 schema-defined component location except
// `metadata.tools` (where SwiftPM legitimately records itself with scope "excluded").
const collectDocumentComponentProblems = (
  document: CycloneDxDocument,
  forbiddenSet: ReadonlySet<string>
): string[] => {
  const problems: string[] = [];
  const primary = document.metadata?.component;
  if (primary) {
    problems.push(
      ...collectComponentProblems(primary, "metadata.component", forbiddenSet)
    );
  }

  problems.push(
    ...collectComponentListProblems(
      document.components,
      "components",
      forbiddenSet
    ),
    ...collectComponentListProblems(
      document.declarations?.targets?.components,
      "declarations.targets.components",
      forbiddenSet
    )
  );

  for (const [formulaIndex, formula] of (
    document.formulation ?? []
  ).entries()) {
    problems.push(
      ...collectComponentListProblems(
        formula.components,
        `formulation[${formulaIndex}].components`,
        forbiddenSet
      )
    );
  }

  for (const [index, annotation] of (document.annotations ?? []).entries()) {
    if (annotation.annotator?.component) {
      problems.push(
        ...collectComponentProblems(
          annotation.annotator.component,
          `annotations[${index}].annotator.component`,
          forbiddenSet
        )
      );
    }
  }

  for (const [vulnIndex, vulnerability] of (
    document.vulnerabilities ?? []
  ).entries()) {
    const { tools } = vulnerability;
    if (tools && !Array.isArray(tools)) {
      problems.push(
        ...collectComponentListProblems(
          tools.components,
          `vulnerabilities[${vulnIndex}].tools.components`,
          forbiddenSet
        )
      );
    }
  }

  return problems;
};

const collectDependencyProblems = (
  dependencies: readonly CycloneDxDependency[] | undefined,
  forbiddenSet: ReadonlySet<string>
): string[] => {
  const problems: string[] = [];
  for (const [index, dependency] of (dependencies ?? []).entries()) {
    if (
      dependency.ref &&
      isForbiddenTargetIdentifier(dependency.ref, forbiddenSet)
    ) {
      problems.push(
        `dependencies[${index}].ref references forbidden test target "${dependency.ref}"`
      );
    }
    for (const targetRef of dependency.dependsOn ?? []) {
      if (isForbiddenTargetIdentifier(targetRef, forbiddenSet)) {
        problems.push(
          `dependencies[${index}].dependsOn references forbidden test target "${targetRef}"`
        );
      }
    }
    for (const providedRef of dependency.provides ?? []) {
      if (isForbiddenTargetIdentifier(providedRef, forbiddenSet)) {
        problems.push(
          `dependencies[${index}].provides references forbidden test target "${providedRef}"`
        );
      }
    }
  }
  return problems;
};

/**
 * Validates one SwiftPM CycloneDX 1.7 SBOM document for schema conformance,
 * expected shipped product identity, and absence of test or excluded targets.
 */
export const verifySwiftSbomDocument = (
  document: CycloneDxDocument,
  options: VerifyDocumentOptions
): string[] => {
  const schemaProblems = validateCycloneDx17Schema(document);
  if (schemaProblems.length > 0) {
    return schemaProblems;
  }

  const problems: string[] = [];

  if (document.bomFormat !== "CycloneDX") {
    problems.push(
      `expected bomFormat "CycloneDX", got ${JSON.stringify(document.bomFormat)}`
    );
  }
  if (document.specVersion !== "1.7") {
    problems.push(
      `expected specVersion "1.7", got ${JSON.stringify(document.specVersion)}`
    );
  }

  const forbiddenSet = new Set(options.forbiddenTestTargets);
  problems.push(
    ...collectPrimaryComponentProblems(
      document.metadata?.component,
      options.expectedProduct
    ),
    ...collectDocumentComponentProblems(document, forbiddenSet),
    ...collectDependencyProblems(document.dependencies, forbiddenSet)
  );

  return problems;
};

const collectJsonFilesRecursively = (
  dirPath: string,
  problems: string[],
  visitedDirs = new Set<string>()
): string[] => {
  const jsonFiles: string[] = [];
  let realDirPath: string;
  try {
    realDirPath = realpathSync(dirPath);
  } catch (error) {
    problems.push(
      `unable to resolve SBOM directory ${dirPath}: ${error instanceof Error ? error.message : String(error)}`
    );
    return jsonFiles;
  }
  if (visitedDirs.has(realDirPath)) {
    return jsonFiles;
  }
  visitedDirs.add(realDirPath);

  let entries;
  try {
    entries = readdirSync(dirPath, { withFileTypes: true }).toSorted(
      (left, right) => left.name.localeCompare(right.name)
    );
  } catch (error) {
    problems.push(
      `unable to read SBOM directory ${dirPath}: ${error instanceof Error ? error.message : String(error)}`
    );
    return jsonFiles;
  }

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      jsonFiles.push(
        ...collectJsonFilesRecursively(fullPath, problems, visitedDirs)
      );
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".json")) {
      jsonFiles.push(fullPath);
    } else if (entry.isSymbolicLink()) {
      try {
        const stats = statSync(fullPath);
        if (stats.isDirectory()) {
          jsonFiles.push(
            ...collectJsonFilesRecursively(fullPath, problems, visitedDirs)
          );
        } else if (
          stats.isFile() &&
          entry.name.toLowerCase().endsWith(".json")
        ) {
          jsonFiles.push(fullPath);
        }
      } catch (error) {
        problems.push(
          `unable to inspect SBOM entry ${fullPath}: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
  }

  return jsonFiles;
};

interface VerifyProductResult {
  checkedFile?: string;
  problems: string[];
}

const verifyProductSbomDirectory = (
  product: string,
  options: VerifyDirectoryOptions,
  accountedJsonFiles: Set<string>
): VerifyProductResult => {
  const problems: string[] = [];
  const productDir = path.join(options.sbomDir, product);
  if (!existsSync(productDir)) {
    return {
      problems: [
        `missing SBOM directory for shipped product "${product}": ${productDir}`,
      ],
    };
  }

  let productEntries;
  try {
    if (!statSync(productDir).isDirectory()) {
      return {
        problems: [
          `expected SBOM directory for shipped product "${product}", found non-directory: ${productDir}`,
        ],
      };
    }
    productEntries = readdirSync(productDir, { withFileTypes: true });
  } catch (error) {
    return {
      problems: [
        `unable to read SBOM directory for shipped product "${product}" (${productDir}): ${error instanceof Error ? error.message : String(error)}`,
      ],
    };
  }

  const jsonFiles = productEntries
    .filter(
      (entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".json")
    )
    .map((entry) => entry.name)
    .toSorted((left, right) => left.localeCompare(right));

  if (jsonFiles.length === 0) {
    return {
      problems: [
        `no CycloneDX JSON SBOM found for shipped product "${product}" in ${productDir}`,
      ],
    };
  }
  if (jsonFiles.length > 1) {
    for (const fileName of jsonFiles) {
      accountedJsonFiles.add(path.join(productDir, fileName));
    }
    return {
      problems: [
        `expected 1 SBOM JSON file for "${product}" in ${productDir}, found ${jsonFiles.length}: ${jsonFiles.join(", ")}`,
      ],
    };
  }

  const sbomPath = path.join(productDir, jsonFiles[0] ?? "");
  accountedJsonFiles.add(sbomPath);

  let parsed: CycloneDxDocument;
  try {
    // SAFETY: JSON.parse output is immediately validated against CycloneDX 1.7 JSON Schema.
    parsed = JSON.parse(readFileSync(sbomPath, "utf-8")) as CycloneDxDocument;
  } catch (error) {
    return {
      checkedFile: sbomPath,
      problems: [
        `${sbomPath}: invalid JSON (${error instanceof Error ? error.message : String(error)})`,
      ],
    };
  }

  const docProblems = verifySwiftSbomDocument(parsed, {
    expectedProduct: product,
    forbiddenTestTargets: options.forbiddenTestTargets,
  });
  for (const problem of docProblems) {
    problems.push(`${product} (${path.basename(sbomPath)}): ${problem}`);
  }

  return { checkedFile: sbomPath, problems };
};

/**
 * Verifies a directory containing per-product subdirectories
 * (`<sbomDir>/<product>/*.json`) for all shipped Swift products.
 */
export const verifySwiftSbomDirectory = (
  options: VerifyDirectoryOptions
): VerifyDirectoryResult => {
  const problems: string[] = [];
  const checkedFiles: string[] = [];

  if (options.shippedProducts.length === 0) {
    return {
      checkedFiles,
      problems: ["expected at least one shipped Swift product to verify"],
    };
  }

  if (!existsSync(options.sbomDir)) {
    return {
      checkedFiles,
      problems: [`SBOM directory does not exist: ${options.sbomDir}`],
    };
  }

  let topEntries;
  try {
    topEntries = readdirSync(options.sbomDir, {
      withFileTypes: true,
    }).toSorted((left, right) => left.name.localeCompare(right.name));
  } catch (error) {
    return {
      checkedFiles,
      problems: [
        `unable to read SBOM directory ${options.sbomDir}: ${error instanceof Error ? error.message : String(error)}`,
      ],
    };
  }

  const expectedSet = new Set(options.shippedProducts);
  for (const entry of topEntries) {
    if (entry.isDirectory() && !expectedSet.has(entry.name)) {
      problems.push(
        `unexpected product directory "${entry.name}" in ${options.sbomDir}`
      );
    }
  }

  const accountedJsonFiles = new Set<string>();
  for (const product of options.shippedProducts) {
    const productResult = verifyProductSbomDirectory(
      product,
      options,
      accountedJsonFiles
    );
    if (productResult.checkedFile) {
      checkedFiles.push(productResult.checkedFile);
    }
    problems.push(...productResult.problems);
  }

  const allJsonFiles = collectJsonFilesRecursively(options.sbomDir, problems);
  for (const jsonPath of allJsonFiles) {
    if (!accountedJsonFiles.has(jsonPath)) {
      const relativePath = path.relative(options.sbomDir, jsonPath);
      problems.push(
        `unexpected unvalidated JSON file in SBOM tree: ${relativePath}`
      );
    }
  }

  return { checkedFiles, problems };
};

const main = (): void => {
  const { values } = parseArgs({
    options: {
      dir: { type: "string" },
      manifest: { default: "Package.swift", type: "string" },
      "manifest-json": { type: "string" },
    },
  });

  if (!values.dir) {
    throw new Error(
      "Usage: node tools/ci/verify-swift-sbom.ts --dir <sbom-dir> [--manifest-json <dump-package.json> | --manifest Package.swift]"
    );
  }

  const { shippedProducts, testTargets } = values["manifest-json"]
    ? parseSwiftDumpPackage(
        readFileSync(path.resolve(values["manifest-json"]), "utf-8")
      )
    : parseSwiftManifest(readFileSync(path.resolve(values.manifest), "utf-8"));
  const result = verifySwiftSbomDirectory({
    forbiddenTestTargets: testTargets,
    sbomDir: path.resolve(values.dir),
    shippedProducts,
  });

  if (result.problems.length > 0) {
    for (const problem of result.problems) {
      process.stderr.write(`::error::${problem}\n`);
    }
    process.stderr.write(
      `Swift SBOM verification failed with ${result.problems.length} error(s).\n`
    );
    process.exitCode = 1;
    return;
  }

  process.stdout.write(
    `Verified ${result.checkedFiles.length} CycloneDX 1.7 Swift SDK SBOM(s): ${shippedProducts.join(", ")}\n`
  );
};

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main();
}
