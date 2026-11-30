import { once } from 'node:events';
import { createServer } from 'node:http';

import type { V3InitOutput, V3Wording } from '@inth/sdk/schema/v3';

import { handleFixtureRequest } from '../../../../internals/next-compat/shared/src/fixture';
import {
	toWebRequest,
	writeWebResponse,
} from '../../../../internals/next-compat/shared/src/fixture/node-adapter';

export interface FixtureTranslationOverrides {
	common?: {
		acceptAll?: string;
		customize?: string;
		rejectAll?: string;
		save?: string;
	};
	consentManagerDialog?: {
		description?: string;
		title?: string;
	};
	consentTypes?: Record<
		string,
		{
			description?: string;
			title?: string;
		}
	>;
	cookieBanner?: {
		description?: string;
		title?: string;
	};
}

const applyWordingOverrides = function applyWordingOverrides(
	wording: V3Wording,
	overrides: FixtureTranslationOverrides
): V3Wording {
	const entries: [string, string | undefined][] = [
		['control.accept-all', overrides.common?.acceptAll],
		['control.reject-all', overrides.common?.rejectAll],
		['control.settings-link', overrides.common?.customize],
		['control.save', overrides.common?.save],
		['firstLayer.title', overrides.cookieBanner?.title],
		['firstLayer.body', overrides.cookieBanner?.description],
		['dialog.title', overrides.consentManagerDialog?.title],
		['dialog.intro', overrides.consentManagerDialog?.description],
	];
	for (const [purpose, copy] of Object.entries(overrides.consentTypes ?? {})) {
		entries.push(
			[`control.purpose:${purpose}`, copy.title],
			[`control.purpose:${purpose}.description`, copy.description]
		);
	}
	const slotMap = new Map<string, string>();
	for (const [slot, text] of entries) {
		if (text !== undefined) {
			slotMap.set(slot, text);
		}
	}
	if (slotMap.size === 0) {
		return wording;
	}
	return {
		...wording,
		slots: wording.slots.map(([slot, text, locked, lang]) => {
			const next = slotMap.get(slot);
			return next !== undefined && !locked
				? [slot, next, locked, lang]
				: [slot, text, locked, lang];
		}),
	};
};

/** The existing protocol fixture, with a controllable outage for SSR tests. */
export const startExampleFixture = async function startExampleFixture(
	options: {
		translations?: FixtureTranslationOverrides;
	} = {}
) {
	let failing = false;
	const server = createServer(async (request, response) => {
		try {
			const webRequest = await toWebRequest(request);
			const segments = new URL(webRequest.url).pathname
				.split('/')
				.filter(Boolean)
				.slice(2);
			const route = segments.join('/');
			let result: Response;
			if (request.method === 'OPTIONS') {
				result = new Response(null, { status: 204 });
			} else if (
				failing &&
				[
					'v1/consent/init',
					'v1/consent/manifest',
					'v1/consent/wording',
				].includes(route)
			) {
				result = Response.json(
					{ error: 'Fixture unavailable' },
					{ status: 503 }
				);
			} else {
				result = await handleFixtureRequest(webRequest, segments);
			}
			if (result.ok && options.translations && route === 'v1/consent/wording') {
				const wording = (await result.json()) as V3Wording;
				result = Response.json(
					applyWordingOverrides(wording, options.translations),
					{ headers: result.headers }
				);
			} else if (
				result.ok &&
				options.translations &&
				route === 'v1/consent/init'
			) {
				const init = (await result.json()) as V3InitOutput;
				init.wording = applyWordingOverrides(
					init.wording,
					options.translations
				);
				result = Response.json(init, { headers: result.headers });
			}
			if (request.headers.origin) {
				result.headers.set(
					'access-control-allow-origin',
					request.headers.origin
				);
				result.headers.set('access-control-allow-credentials', 'true');
				result.headers.set('vary', 'origin');
			}
			result.headers.set(
				'access-control-allow-methods',
				'GET, POST, PATCH, DELETE, OPTIONS'
			);
			result.headers.set(
				'access-control-allow-headers',
				request.headers['access-control-request-headers'] ?? '*'
			);
			await writeWebResponse(result, response);
		} catch (error) {
			console.error('Fixture request failed', error);
			response.statusCode = 500;
			response.setHeader('content-type', 'text/plain; charset=utf-8');
			response.setHeader('x-content-type-options', 'nosniff');
			response.end('Fixture request failed');
		}
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const address = server.address();
	if (!address || typeof address === 'string') {
		throw new Error('No fixture address');
	}
	return {
		async close() {
			const closed = once(server, 'close');
			server.closeAllConnections();
			server.close();
			await closed;
		},
		projectUrl: `http://127.0.0.1:${address.port}/api/inth`,
		setFailure(value: boolean) {
			failing = value;
		},
	};
};
