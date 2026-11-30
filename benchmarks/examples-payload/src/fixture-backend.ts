/**
 * A consent backend for the examples: the `/v1` consent routes and the
 * script-tag build at `/inth.js`.
 *
 * The manifest comes from the measured checkout's own
 * `buildBrowserBenchManifest()`, so its schema and the example's runtime
 * always come from the same revision. Every example builds and runs
 * against this server, and the runner routes the hard-coded
 * `*.inth.app` hosts here too.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { basename, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

export interface FixtureBackend {
	url: string;
	manifest: unknown;
	init: unknown;
	/** Requests per endpoint since the last reset, keyed `GET /v1/consent/init`. */
	counts: () => Record<string, number>;
	reset: () => void;
	close: () => Promise<void>;
}

export interface FixtureBackendOptions {
	/** Checkout whose policy fixtures and browser build to serve. */
	root: string;
	port: number;
	latencyMs: number;
}

interface PolicyFixturesModule {
	buildBrowserBenchManifest: () => unknown;
	resolveBrowserBenchInit: (manifest: never) => unknown;
}

/** The schema-3 fixture module of a checkout that has one. */
export interface V3FixtureModule {
	buildInitResponse: (territory: string) => unknown;
	buildManifestResponse: () => unknown;
	handleFixtureRequest: (
		request: Request,
		segments: string[]
	) => Promise<Response> | Response;
}

const V3_FIXTURE = 'internals/next-compat/shared/src/fixture/index.ts';

const isSchema3Manifest = (value: unknown): boolean =>
	typeof value === 'object' &&
	value !== null &&
	(value as { schema?: unknown }).schema === 3;

export const loadV3Fixture = async function loadV3Fixture(
	root: string
): Promise<V3FixtureModule | null> {
	const path = join(root, V3_FIXTURE);
	if (!existsSync(path)) {
		return null;
	}
	const module = (await import(
		pathToFileURL(path).href
	)) as Partial<V3FixtureModule>;
	if (
		typeof module.handleFixtureRequest !== 'function' ||
		typeof module.buildManifestResponse !== 'function' ||
		typeof module.buildInitResponse !== 'function'
	) {
		return null;
	}
	const manifest = await module.buildManifestResponse();
	if (!isSchema3Manifest(manifest)) {
		return null;
	}
	return module as V3FixtureModule;
};

/** The contract-2 routes of a checkout that has them (`/init`, `/state`, `/commands`). */
interface V2Backend {
	init: (query: Record<string, string>) => Promise<unknown>;
	state: (body: never) => Promise<unknown>;
	commands: (batch: never) => Promise<unknown>;
}

const V2_BACKEND = 'packages/sdk/core/src/session/__tests__/bench-backend.ts';

/** The checkout's contract-2 backend, or `null` for a revision without one. */
const loadV2Backend = async function loadV2Backend(
	root: string
): Promise<V2Backend | null> {
	const path = join(root, V2_BACKEND);
	if (!existsSync(path)) {
		return null;
	}
	const module = (await import(pathToFileURL(path).href)) as {
		createBenchBackend: () => V2Backend;
	};
	return module.createBenchBackend();
};

/**
 * Set by the runner when it routes a hard-coded host here, so `/inth.js`
 * is configured for the origin the page asked for.
 */
export const PUBLIC_ORIGIN_HEADER = 'x-examples-payload-origin';

const FIXTURE_SUBJECT_ID = '019a0000-0000-7000-8000-000000000001';
const FIXTURE_RECORD_ID = '019a0000-0000-7000-8000-000000000002';

/**
 * The configuration `@c15t/backend` puts in front of the full script-tag
 * build (`packages/backend/src/http/script.ts`): hosted mode against the
 * backend that served it.
 */
export const scriptPrelude = function scriptPrelude(projectUrl: string) {
	const config = JSON.stringify({ mode: 'hosted', projectUrl });
	return `(function(c){window.inth=window.inth||[];Array.isArray(window.inth)?window.inth.unshift(["config",c]):window.inth.config(c)})(${config});\n`;
};

const readBody = async function readBody(
	request: IncomingMessage
): Promise<string> {
	const chunks: Buffer[] = [];
	for await (const chunk of request) {
		chunks.push(chunk as Buffer);
	}
	return Buffer.concat(chunks).toString('utf8');
};

/**
 * Cross-origin with credentials: echo the caller's origin and any
 * requested headers, because examples send Inth's protocol headers.
 */
const corsHeaders = function corsHeaders(
	request: IncomingMessage
): Record<string, string> {
	const { origin } = request.headers;
	if (!origin) {
		return {};
	}
	return {
		'access-control-allow-credentials': 'true',
		'access-control-allow-headers':
			request.headers['access-control-request-headers'] ?? '*',
		'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
		'access-control-allow-origin': origin,
		'access-control-max-age': '600',
		vary: 'origin',
	};
};

/**
 * The answer to `/init` and to the contract-2 `POST /state` and
 * `POST /commands`, or `undefined` for any other request.
 */
const answerPolicy = async function answerPolicy(
	request: IncomingMessage,
	url: URL,
	init: unknown,
	v2: V2Backend | null
): Promise<unknown> {
	if (url.pathname === '/v1/consent/init') {
		return v2 ? v2.init(Object.fromEntries(url.searchParams)) : init;
	}
	if (v2 === null || request.method !== 'POST') {
		return undefined;
	}
	if (url.pathname === '/v1/consent/state') {
		return v2.state(JSON.parse(await readBody(request)) as never);
	}
	if (url.pathname === '/v1/consent/commands') {
		return v2.commands(JSON.parse(await readBody(request)) as never);
	}
	return undefined;
};

const toWebRequest = async function toWebRequest(
	request: IncomingMessage,
	url: URL
): Promise<Request> {
	const headers = new Headers();
	for (const [key, value] of Object.entries(request.headers)) {
		if (Array.isArray(value)) {
			headers.set(key, value.join(', '));
		} else if (value !== undefined) {
			headers.set(key, value);
		}
	}
	if (!headers.has('x-inth-country') && !headers.has('cf-ipcountry')) {
		headers.set('x-inth-country', 'DE');
	}
	const method = request.method ?? 'GET';
	const body =
		method === 'GET' || method === 'HEAD' ? undefined : await readBody(request);
	return new Request(url, { body, headers, method });
};

const recordResponseBody = async function recordResponseBody(
	request: IncomingMessage
): Promise<{ recordId: string; subjectId: string }> {
	const raw = await readBody(request);
	const parsed = (JSON.parse(raw || '{}') ?? {}) as { subjectId?: string };
	// A `sub_` ID is answered with the subject's UUID, as the backend does.
	const subjectId =
		parsed.subjectId && !parsed.subjectId.startsWith('sub_')
			? parsed.subjectId
			: FIXTURE_SUBJECT_ID;
	return { recordId: FIXTURE_RECORD_ID, subjectId };
};

const respondFromV3Fixture = async function respondFromV3Fixture(
	v3: V3FixtureModule,
	request: IncomingMessage,
	response: ServerResponse,
	url: URL
): Promise<void> {
	const segments = url.pathname.split('/').filter(Boolean);
	const fixtureResponse = await v3.handleFixtureRequest(
		await toWebRequest(request, url),
		segments
	);
	const headers: Record<string, string> = { ...corsHeaders(request) };
	fixtureResponse.headers.forEach((value, headerKey) => {
		headers[headerKey] = value;
	});
	response.writeHead(fixtureResponse.status, headers);
	response.end(Buffer.from(await fixtureResponse.arrayBuffer()));
};

/**
 * Start the fixture backend for one checkout.
 *
 * @param options - Checkout root, port and simulated latency.
 * @returns The running backend.
 */
export const startFixtureBackend = async function startFixtureBackend(
	options: FixtureBackendOptions
): Promise<FixtureBackend> {
	const v3 = await loadV3Fixture(options.root);
	let manifest: unknown;
	let init: unknown;
	let v2: V2Backend | null = null;
	if (v3) {
		manifest = v3.buildManifestResponse();
		init = v3.buildInitResponse('DE');
	} else {
		const fixturesPath = join(
			options.root,
			'benchmarks/shared/src/policy-fixtures.ts'
		);
		const fixtures = (await import(
			pathToFileURL(fixturesPath).href
		)) as PolicyFixturesModule;
		manifest = await fixtures.buildBrowserBenchManifest();
		init = await fixtures.resolveBrowserBenchInit(manifest as never);
		v2 = await loadV2Backend(options.root);
	}
	const browserDist = join(options.root, 'packages/sdk/browser/dist');
	let counts: Record<string, number> = {};

	const json = function json(
		request: IncomingMessage,
		response: ServerResponse,
		status: number,
		body: unknown,
		cacheControl = 'no-store'
	) {
		response.writeHead(status, {
			...corsHeaders(request),
			'cache-control': cacheControl,
			'content-type': 'application/json',
		});
		response.end(JSON.stringify(body));
	};

	/** The script-tag build and the chunks it loads next to itself. */
	const serveScript = function serveScript(
		request: IncomingMessage,
		response: ServerResponse,
		path: string
	) {
		const file = join(browserDist, basename(path));
		if (!existsSync(file)) {
			response.writeHead(404, corsHeaders(request));
			response.end();
			return;
		}
		response.writeHead(200, {
			...corsHeaders(request),
			'cache-control': 'no-store',
			'content-type': path.endsWith('.css')
				? 'text/css'
				: 'text/javascript; charset=utf-8',
		});
		const projectUrl =
			request.headers[PUBLIC_ORIGIN_HEADER] ?? `http://${request.headers.host}`;
		response.end(
			path === '/inth.js'
				? `${scriptPrelude(String(projectUrl))}${readFileSync(file, 'utf8')}`
				: readFileSync(file)
		);
	};

	const handle = async function handle(
		request: IncomingMessage,
		response: ServerResponse
	) {
		const method = request.method ?? 'GET';
		const url = new URL(request.url ?? '/', 'http://fixture');
		const path = url.pathname;
		if (method === 'OPTIONS') {
			response.writeHead(204, corsHeaders(request));
			response.end();
			return;
		}
		const key = path.startsWith('/v1/subjects/')
			? `${method} /v1/subjects/:id/link`
			: `${method} ${path}`;
		counts[key] = (counts[key] ?? 0) + 1;
		if (method === 'GET' && /\.(?:js|css)$/u.test(path)) {
			serveScript(request, response, path);
			return;
		}
		if (options.latencyMs > 0) {
			await sleep(options.latencyMs);
		}
		if (v3 && path.startsWith('/v1/consent/')) {
			await respondFromV3Fixture(v3, request, response, url);
			return;
		}
		if (path === '/v1/consent/manifest' && method === 'GET') {
			json(request, response, 200, manifest, 'public, max-age=60');
			return;
		}
		const policy = await answerPolicy(request, url, init, v2);
		if (policy !== undefined) {
			json(request, response, 200, policy);
			return;
		}
		if (path === '/v1/consent/records' && method === 'POST') {
			json(request, response, 200, await recordResponseBody(request));
			return;
		}
		if (path.startsWith('/v1/subjects/') && method === 'POST') {
			await readBody(request);
			json(request, response, 200, {});
			return;
		}
		json(request, response, 404, { error: `no fixture for ${key}` });
	};

	const server = createServer(async (request, response) => {
		try {
			await handle(request, response);
		} catch (error) {
			response.writeHead(500);
			response.end(String(error));
		}
	});
	await new Promise<void>((resolve, reject) => {
		server.once('error', reject);
		server.listen(options.port, '127.0.0.1', () => resolve());
	});

	return {
		close: () =>
			new Promise<void>((resolve) => {
				server.closeAllConnections();
				server.close(() => resolve());
			}),
		counts: () => ({ ...counts }),
		init,
		manifest,
		reset: () => {
			counts = {};
		},
		url: `http://127.0.0.1:${options.port}`,
	};
};
