// A local stand-in for the hosted consent backend, so a fixture's build and
// its server never reach production. It answers the c15t v3 routes
// (`/manifest`, `/subjects`, `/sessions`) and the Inth `/v1` routes with the
// same latency, and wraps the command that needs it:
//
//   node mock-backend.ts --port 4501 --manifest backend/manifest.json -- next build
//
// `--manifest` serves a fixed manifest file. `--handler` loads a module whose
// default export answers requests first, for a backend that needs logic, such
// as the Inth policy engine. Saves and session reports nothing answers get a
// fixed acknowledgement. Every request is logged to stderr so a run shows
// which routes each SDK called.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type {
  IncomingHttpHeaders,
  IncomingMessage,
  ServerResponse,
} from "node:http";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

export interface MockRequest {
  method: string;
  /** The pathname without a trailing slash. */
  path: string;
  query: URLSearchParams;
  body: string;
  headers: IncomingHttpHeaders;
}
export interface MockResponse {
  status?: number;
  body: unknown;
  cacheControl?: string;
}
/** Answers a request, or returns `undefined` to use the built-in routes. */
export type MockHandler = (
  request: MockRequest
) => Promise<MockResponse | undefined>;

const separator = process.argv.indexOf("--");
if (separator === -1 || separator === process.argv.length - 1) {
  throw new Error(
    "Usage: mock-backend.ts --port <port> (--manifest <file> | --handler <module>) [--latency-ms <ms>] -- <command> [args...]"
  );
}
const { values } = parseArgs({
  args: process.argv.slice(2, separator),
  options: {
    handler: { type: "string" },
    // MOCK_BACKEND_LATENCY_MS sets it for every fixture in a run.
    "latency-ms": {
      default: process.env.MOCK_BACKEND_LATENCY_MS ?? "0",
      type: "string",
    },
    manifest: { type: "string" },
    port: { type: "string" },
  },
});
const [command, ...commandArgs] = process.argv.slice(separator + 1);
const port = Number(values.port);
const latencyMs = Number(values["latency-ms"]);
if (!command) {
  throw new Error("Missing command.");
}
if (!Number.isInteger(port) || port <= 0) {
  throw new Error("--port is required.");
}
if (!(values.manifest || values.handler)) {
  throw new Error("Pass --manifest, --handler or both.");
}
if (!Number.isFinite(latencyMs) || latencyMs < 0) {
  throw new Error("--latency-ms must be a non-negative number.");
}
const manifest: unknown = values.manifest
  ? JSON.parse(readFileSync(values.manifest, "utf-8"))
  : undefined;
const handler = values.handler
  ? (
      (await import(pathToFileURL(path.resolve(values.handler)).href)) as {
        default: MockHandler;
      }
    ).default
  : undefined;

const SUBJECT_ID = "019a0000-0000-7000-8000-000000000001";
const RECORD_ID = "019a0000-0000-7000-8000-000000000002";
// The production backend's caching for the manifest.
const MANIFEST_CACHE = "public, s-maxage=300, stale-while-revalidate=86400";

const counts: Record<string, number> = {};

function cors(request: IncomingMessage): Record<string, string> {
  const { origin } = request.headers;
  if (!origin) {
    return {};
  }
  return {
    "access-control-allow-credentials": "true",
    "access-control-allow-headers":
      request.headers["access-control-request-headers"] ?? "*",
    "access-control-allow-methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS",
    "access-control-allow-origin": origin,
    "access-control-max-age": "600",
    vary: "origin",
  };
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf-8");
}

function parseJSON(text: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** The routes every fixture shares. */
function builtIn(request: MockRequest): MockResponse {
  const { body, method } = request;
  const route = `${method} ${request.path}`;
  if (
    manifest !== undefined &&
    (route === "GET /manifest" || route === "GET /v1/consent/manifest")
  ) {
    return { body: manifest, cacheControl: MANIFEST_CACHE };
  }
  if (route === "POST /subjects") {
    // c15t v3 records a save against a subject and echoes its ID.
    const { id } = parseJSON(body);
    return {
      body: {
        consentId: RECORD_ID,
        id: typeof id === "string" ? id : SUBJECT_ID,
        timestamp: new Date().toISOString(),
      },
    };
  }
  if (route === "POST /v1/consent/records") {
    // A `sub_` ID is answered with the subject's UUID, as the backend does.
    const { subjectId } = parseJSON(body);
    return {
      body: {
        recordId: RECORD_ID,
        subjectId:
          typeof subjectId === "string" && !subjectId.startsWith("sub_")
            ? subjectId
            : SUBJECT_ID,
      },
    };
  }
  if (method === "POST") {
    // Session reports and any other write: acknowledged, never stored.
    return { body: {} };
  }
  return { body: { error: `no mock for ${route}` }, status: 404 };
}

async function handle(incoming: IncomingMessage, response: ServerResponse) {
  const method = incoming.method ?? "GET";
  const url = new URL(incoming.url ?? "/", "http://mock-backend");
  const pathname = url.pathname.replace(/\/+$/u, "") || "/";
  const headers = cors(incoming);
  if (method === "OPTIONS") {
    response.writeHead(204, headers);
    response.end();
    return;
  }
  if (pathname === "/__mock/requests") {
    response.writeHead(200, { ...headers, "content-type": "application/json" });
    response.end(JSON.stringify(counts));
    return;
  }
  const key = `${method} ${pathname}`;
  counts[key] = (counts[key] ?? 0) + 1;
  const request: MockRequest = {
    body: method === "GET" ? "" : await readBody(incoming),
    headers: incoming.headers,
    method,
    path: pathname,
    query: url.searchParams,
  };
  if (latencyMs > 0) {
    await sleep(latencyMs);
  }
  const answer = (await handler?.(request)) ?? builtIn(request);
  const status = answer.status ?? 200;
  response.writeHead(status, {
    ...headers,
    "cache-control": answer.cacheControl ?? "no-store",
    "content-type": "application/json",
  });
  response.end(JSON.stringify(answer.body));
  process.stderr.write(`[mock-backend:${port}] ${key} ${status}\n`);
}

const server = createServer(async (incoming, response) => {
  try {
    await handle(incoming, response);
  } catch (error) {
    response.writeHead(500);
    response.end(String(error));
  }
});
server.listen(port, "127.0.0.1");
await once(server, "listening");
process.stderr.write(
  `[mock-backend:${port}] listening, latency ${latencyMs} ms\n`
);

const child = spawn(command, commandArgs, { stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    child.kill(signal);
  });
}
const [code, signal] = (await once(child, "exit")) as [
  number | null,
  NodeJS.Signals | null,
];
server.closeAllConnections();
server.close();
process.exitCode = code ?? (signal ? 1 : 0);
