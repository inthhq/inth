// The Inth project this fixture's mock backend simulates. The schema 3
// policy routes are answered by the installed SDK's own in-memory policy
// engine (`createSessionTestingTransport`), so the wire format always matches
// the SDK under test. Like the c15t fixture's production project, a visitor
// from the EEA, GB or an unknown location gets the European opt-in choice
// prompt; US-CA gets an opt-out policy and JP a third one.
//
// `withConsentManifest` still bundles a schema 2 manifest at build time, which
// it asks for with `?manifestLevel=1`. The schema 3 render path reads the
// manifest without that parameter, once per server process.
import type { MockHandler } from "@cookiebench/fixture-support/mock-backend";
import {
  buildConsentManifestFromConfig,
  policyRulePresets,
} from "@inth/sdk/schema/types";
import { parseV3Manifest } from "@inth/sdk/schema/v3";
import type {
  V3CommandBatch,
  V3InitOutput,
  V3StateRequest,
} from "@inth/sdk/schema/v3";
import { createSessionTestingTransport } from "@inth/sdk/testing";

const purposes = ["measurement", "marketing"] as const;
const transports = {
  DE: createSessionTestingTransport({ purposes, territory: "DE" }),
  JP: createSessionTestingTransport({ purposes, territory: "JP" }),
  "US-CA": createSessionTestingTransport({ purposes, territory: "US-CA" }),
};

const [de, usCa, jp] = (await Promise.all([
  transports.DE.init({}),
  transports["US-CA"].init({}),
  transports.JP.init({}),
])) as unknown as V3InitOutput[];
if (!(de && usCa && jp)) {
  throw new Error("The testing transport answered no init.");
}

// The engine's placeholder config and release IDs use a `sha256:` prefix,
// which a schema 3 manifest rejects; the SDK's Astro fixture renames them too.
const artifact = {
  ...de.artifact,
  config: de.artifact.config.replace(/^sha256:/u, "config:"),
  release: de.artifact.release.replace(/^sha256:/u, "release:"),
};
const withArtifact = <T extends object>(init: T): T => ({ ...init, artifact });

const manifest = parseV3Manifest({
  ageBounds: de.ageBounds,
  artifact,
  envelopeInputs: {
    adapters: de.envelopeInputs.adapters,
    agentOptOutRequiresSignedPermission:
      de.envelopeInputs.agentOptOutRequiresSignedPermission,
    legalLinks: de.envelopeInputs.legalLinks,
    services: de.envelopeInputs.services,
  },
  issuedAt: new Date().toISOString(),
  policies: {
    [de.policy.hash]: de.policy,
    [jp.policy.hash]: jp.policy,
    [usCa.policy.hash]: usCa.policy,
  },
  schema: 3,
  table: [
    ["DE", "unknown", de.policy.hash],
    ["GB", "unknown", de.policy.hash],
    ["US-CA", "unknown", usCa.policy.hash],
    ["JP", "unknown", jp.policy.hash],
    // The SDK reads `*fallback` (V3_FALLBACK_TERRITORY) as the catch-all row.
    ["*fallback", "unknown", de.policy.hash],
  ],
  territories: {
    DE: { parent: "EU" },
    EU: {},
    GB: {},
    JP: {},
    US: {},
    "US-CA": { parent: "US" },
  },
  validUntil: null,
  wording: {
    default: de.wording.default,
    offer: de.wording.offer,
    templateSet: de.wording.templateSet,
  },
});

// The same rules as the c15t fixture's production project.
const buildManifest = await buildConsentManifestFromConfig({
  appName: "cookiebench",
  branding: "inth",
  policyRules: [
    policyRulePresets.europeOptIn(),
    policyRulePresets.quebecOptIn(),
    policyRulePresets.californiaOptOut(),
    policyRulePresets.worldOptOutNoPrompt(),
  ],
});

/** The visitor's policy, by the location headers a CDN would add. */
function transportFor(headers: Record<string, string | string[] | undefined>) {
  const read = (name: string) => {
    const value = headers[name];
    return typeof value === "string" ? value.toUpperCase() : undefined;
  };
  const country = read("x-inth-country") ?? read("x-vercel-ip-country");
  const region = read("x-inth-region") ?? read("x-vercel-ip-country-region");
  if (country === "JP") {
    return transports.JP;
  }
  if (country === "US" && region === "CA") {
    return transports["US-CA"];
  }
  return transports.DE;
}

const cacheControl = "public, s-maxage=300, stale-while-revalidate=86400";

// oxlint-disable-next-line consistent-return -- Unanswered requests fall through to the built-in routes.
const handler: MockHandler = async (request) => {
  const { body, headers, method, path, query } = request;
  if (method === "GET" && path === "/v1/consent/manifest") {
    return {
      body: query.has("manifestLevel") ? buildManifest : manifest,
      cacheControl,
    };
  }
  if (method === "GET" && path === "/v1/consent/wording") {
    return {
      body: {
        ...de.wording,
        language: query.get("lang") ?? de.wording.language,
      },
      cacheControl,
    };
  }
  if (method === "GET" && path === "/v1/consent/init") {
    const init = await transportFor(headers).init({
      ...(query.get("age") ? { age: query.get("age") ?? undefined } : {}),
      ...(query.get("b") ? { b: query.get("b") ?? undefined } : {}),
      ...(query.get("lang") ? { lang: query.get("lang") ?? undefined } : {}),
    });
    return { body: withArtifact(init) };
  }
  if (method === "POST" && path === "/v1/consent/state") {
    return {
      body: await transportFor(headers).state(
        JSON.parse(body) as V3StateRequest
      ),
    };
  }
  if (method === "POST" && path === "/v1/consent/commands") {
    return {
      body: await transportFor(headers).commands(
        JSON.parse(body) as V3CommandBatch
      ),
    };
  }
};

export default handler;
