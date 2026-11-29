import type { IncomingMessage, ServerResponse } from 'node:http';

import type { Plugin } from 'vite';

import { handleMockRequest } from './backend';

const readJson = async function readJson(
	req: IncomingMessage
): Promise<unknown> {
	const chunks: Buffer[] = [];
	for await (const chunk of req) {
		chunks.push(chunk as Buffer);
	}
	const text = Buffer.concat(chunks).toString('utf8');
	return text ? JSON.parse(text) : undefined;
};

const respond = async function respond(
	req: IncomingMessage,
	res: ServerResponse,
	next: (error?: unknown) => void
): Promise<void> {
	const url = new URL(req.url ?? '/', 'http://sandbox.local');
	try {
		const method = req.method ?? 'GET';
		const body = method === 'POST' ? await readJson(req) : undefined;
		const visitor = req.headers['x-sandbox-visitor'];
		const response = handleMockRequest(
			method,
			url,
			body,
			typeof visitor === 'string' ? visitor : undefined
		);
		if (!response) {
			next();
			return;
		}
		res.statusCode = response.status;
		res.setHeader('content-type', 'application/json');
		res.end(JSON.stringify(response.body));
	} catch (error) {
		res.statusCode = 500;
		res.setHeader('content-type', 'application/json');
		res.end(JSON.stringify({ code: 'mock_error', message: String(error) }));
	}
};

const middleware = function middleware(
	req: IncomingMessage,
	res: ServerResponse,
	next: (error?: unknown) => void
): void {
	// `respond` answers its own failures with a 500.
	void respond(req, res, next);
};

/** Serves the mocked v2 backend from the dev and preview servers. */
export const mockV2Backend = function mockV2Backend(): Plugin {
	return {
		configurePreviewServer(server) {
			server.middlewares.use(middleware);
		},
		configureServer(server) {
			server.middlewares.use(middleware);
		},
		name: 'inth-sandbox-mock-v2-backend',
	};
};
