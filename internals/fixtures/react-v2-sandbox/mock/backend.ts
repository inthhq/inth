/**
 * The mocked v2 backend: `/init`, `/state` and `/commands` (plus manifest
 * mode's `/manifest` and `/context`) for each scenario, answered by the
 * conformance fixture transport, which applies every command with the
 * policy-packs engine. State lives in this process, so choices survive a
 * page reload and are lost when the dev server restarts.
 *
 * Routes: `/mock/<scenario>/v1/consent/<route>`, and for the debug panel
 * `/mock/<scenario>/_sandbox/{state,reset,publish-update}`.
 */
import { createMockV2Transport } from '@inth/conformance/fixtures/v2-envelopes';
import type { MockV2Transport } from '@inth/conformance/fixtures/v2-envelopes';
import type {
	V2CommandBatch,
	V2InitQuery,
	V2StateRequest,
} from '@inth/sdk-schema/v2';
import type { V2View } from '@inth/sdk/session';

import { sandboxManifest } from '../src/manifest';
import { scenarioById } from '../src/scenarios';
import type { Scenario, ScenarioId } from '../src/scenarios';

export interface MockResponse {
	status: number;
	body: unknown;
}

interface Backend {
	transport: MockV2Transport;
	/** `policy-update` only: 1 before the update is published, 2 after. */
	policyVersion: 1 | 2;
	/** Every v2 route the page called, in order. */
	calls: string[];
}

const backends = new Map<ScenarioId, Backend>();

const backendFor = function backendFor(scenario: Scenario): Backend {
	let backend = backends.get(scenario.id);
	if (!backend) {
		backend = {
			calls: [],
			policyVersion: scenario.id === 'policy-update' ? 1 : 2,
			transport: createMockV2Transport(scenario.place),
		};
		backends.set(scenario.id, backend);
	}
	return backend;
};

const MEASUREMENT_ONLY = new Set(['posthog']);

/**
 * The policy before the update: the DE fixture with only its measurement
 * service and the purpose gates the engine always compiles. Publishing the update serves the full fixture, whose marketing
 * services the visitor has not decided.
 */
const beforeUpdate = function beforeUpdate(init: V2View): V2View {
	const { policy, envelopeInputs } = init;
	return {
		...init,
		envelopeInputs: {
			...envelopeInputs,
			services: envelopeInputs.services.filter((s) =>
				MEASUREMENT_ONLY.has(s.id)
			),
		},
		policy: {
			...policy,
			constraints: policy.constraints.filter(
				(c) =>
					MEASUREMENT_ONLY.has(c.operation) ||
					c.operation.startsWith('purpose:')
			),
			hash: `${policy.hash}-v1`,
			operations: policy.operations.filter(
				(o) => o.synthetic || MEASUREMENT_ONLY.has(o.id)
			),
		},
	};
};

const init = async function init(
	scenario: Scenario,
	query: V2InitQuery
): Promise<V2View> {
	const backend = backendFor(scenario);
	const body = await backend.transport.init(query);
	return backend.policyVersion === 1 ? beforeUpdate(body) : body;
};

const initQuery = (search: URLSearchParams): V2InitQuery => ({
	age: search.get('age') ?? undefined,
	b: search.get('b') ?? undefined,
	lang: search.get('lang') ?? undefined,
	sem: (search.get('sem') ?? '2.0') as V2InitQuery['sem'],
});

const ok = (body: unknown): MockResponse => ({ body, status: 200 });
const notFound: MockResponse = { body: { code: 'not_found' }, status: 404 };

/**
 * Answers one request, or returns `null` for a path outside `/mock/`.
 */
// oxlint-disable-next-line complexity -- One switch over the mock's routes.
export const handleMockRequest = async function handleMockRequest(
	method: string,
	url: URL,
	body: unknown
): Promise<MockResponse | null> {
	const match =
		/^\/mock\/(?<id>[^/]+)\/(?<group>v1\/consent|_sandbox)\/(?<route>[a-z-]+)$/u.exec(
			url.pathname
		);
	if (!match?.groups) {
		return url.pathname.startsWith('/mock/') ? notFound : null;
	}
	const { id, group, route } = match.groups;
	const scenario = scenarioById(id);
	if (!scenario || scenario.mode === 'offline') {
		return notFound;
	}
	const backend = backendFor(scenario);
	const key = `${method} ${group}/${route}`;
	if (group === 'v1/consent') {
		backend.calls.push(route ?? '');
	}
	switch (key) {
		case 'GET v1/consent/init':
			return ok(await init(scenario, initQuery(url.searchParams)));
		case 'POST v1/consent/state':
			return ok({
				state: await backend.transport.state(body as V2StateRequest),
			});
		case 'POST v1/consent/commands':
			return ok(await backend.transport.commands(body as V2CommandBatch));
		case 'GET v1/consent/manifest':
			return ok(sandboxManifest());
		case 'GET v1/consent/context': {
			const fresh = await init(scenario, initQuery(url.searchParams));
			return ok({
				ageBounds: fresh.ageBounds,
				context: fresh.context,
				policyHash: fresh.policy.hash,
				resolution: fresh.resolution,
				serverTime: fresh.serverTime,
			});
		}
		case 'GET _sandbox/state':
			return ok({
				calls: backend.calls,
				policyVersion: backend.policyVersion,
				state: await backend.transport.state({} as V2StateRequest),
			});
		case 'POST _sandbox/reset':
			backends.delete(scenario.id);
			return ok({ reset: scenario.id });
		case 'POST _sandbox/publish-update':
			backend.policyVersion = 2;
			return ok({ policyVersion: 2 });
		default:
			return notFound;
	}
};
