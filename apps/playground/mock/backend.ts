/**
 * The mocked schema-3 backend, one per scenario: `/init`, `/state`,
 * `/commands` and `/impressions` (plus manifest mode's `/manifest` and
 * `/wording`). The
 * policy comes from compiling the scenario's vendor list with the sandbox
 * packs and resolving it per place with the real engine
 * (`../src/model/project.ts`); every command is turned into engine acts and
 * written back to the wire with the same helpers the SDK's own in-memory
 * transport uses (`./wire/`), then applied with the engine's `applyCommand`. State lives in this process, so
 * choices survive a page reload and are lost when the dev server restarts.
 *
 * Routes: `/mock/<scenario>/v1/consent/<route>`, and for the page
 * `/mock/<scenario>/_sandbox/{configure,state}`; configuring a new visitor
 * forgets the old one. `/demo/beacon/*`
 * answers the page's demo network calls.
 */
import type { Artifact } from '@inth/policy-packs/artifact';
import { ageCell } from '@inth/policy-packs/compile';
import {
	applyCommand,
	initialState,
	observeSignals,
} from '@inth/policy-packs/state';
import type { Observed, SessionState } from '@inth/policy-packs/state';
import type { AgeInput, ResolvedPolicy } from '@inth/policy-packs/types';
import { parseAgeParam } from '@inth/sdk-schema/v3';
import type {
	V3CommandBatch,
	V3CommandResult,
	V3CommandsResponse,
	V3StateRequest,
} from '@inth/sdk-schema/v3';

import { AGE_BOUNDS } from '../src/model/packs';
import {
	artifactFor,
	initBody,
	manifestFor,
	resolveFor,
	servicesFromKeys,
	wordingFor,
} from '../src/model/project';
import type { ProjectConfig } from '../src/model/project';
import { scenarioById } from '../src/scenarios';
import type { Scenario, ScenarioId } from '../src/scenarios';
import type { ConfigureRequest } from '../src/settings';
import { localActs } from './wire/wire-command.model';
import { sessionStateToWire } from './wire/wire-state.model';

export interface MockResponse {
	status: number;
	body: unknown;
}

interface Backend {
	config: ProjectConfig;
	configKey: string;
	place: string;
	artifact: Artifact;
	/** How many times the vendor list or pack release changed for this visitor. */
	publishes: number;
	/** The one visitor this scenario's backend holds. */
	state: SessionState;
	lastAge: AgeInput;
	/**
	 * Which visitor this is, a random id per visitor (so a dev-server
	 * restart cannot reuse one). The page sends it on every SDK call, so a
	 * call from a replaced visitor is refused.
	 */
	visitor: string;
	/** Every v2 route the page called, in order. */
	calls: string[];
}

const backends = new Map<ScenarioId, Backend>();

const keyOf = (config: ProjectConfig, place: string): string =>
	JSON.stringify([place, config]);

const backendFor = function backendFor(scenario: Scenario): Backend {
	let backend = backends.get(scenario.id);
	if (!backend) {
		const config: ProjectConfig = {
			packs: { ukNoticeFloor: true },
			services: servicesFromKeys(scenario.presets[0]?.keys ?? []),
		};
		const place = scenario.places[0]?.territory ?? 'GB';
		backend = {
			artifact: artifactFor(config),
			calls: [],
			config,
			configKey: keyOf(config, place),
			lastAge: 'unknown',
			place,
			publishes: 0,
			state: initialState(),
			visitor: crypto.randomUUID(),
		};
		backends.set(scenario.id, backend);
	}
	return backend;
};

const iso = (ms: number): string => new Date(ms).toISOString();

const policyOf = (backend: Backend, age: AgeInput): ResolvedPolicy =>
	resolveFor(
		backend.artifact,
		backend.config,
		backend.place,
		age,
		iso(Date.now())
	).policy;

/** Engine state → schema-3 wire state, as the SDK's own transport writes it. */
const wireState = (
	backend: Backend,
	policy: ResolvedPolicy,
	identified: boolean
) => sessionStateToWire(backend.state, policy, identified);

/**
 * Applies one batch the way the SDK's in-memory transport does: a batch that
 * carries GPC records the signal first, then each command becomes the
 * engine acts the SDK's mirror applies.
 */
const commands = function commands(
	backend: Backend,
	batch: V3CommandBatch
): V3CommandsResponse {
	const policy = policyOf(backend, backend.lastAge);
	const observed: Observed = {
		pending: [...batch.shown.pending],
		revisions: {
			device: batch.shown.revisions.device,
			'known-person': batch.shown.revisions['known-person'],
		},
	};
	if (batch.observedSignals?.includes('gpc')) {
		({ state: backend.state } = observeSignals(
			backend.state,
			{ gpc: true },
			policy
		));
	}
	const results: V3CommandResult[] = [];
	for (const command of batch.commands) {
		const noticeId =
			policy.notices.find((n) => n.version === command.notice)?.id ?? null;
		let effective = false;
		const acts = localActs(
			command,
			{ noticeId, observed, observedSignals: batch.observedSignals ?? [] },
			command.expectedRevision
		);
		for (const act of acts) {
			const result = applyCommand(backend.state, act, { policy });
			backend.state = result.state;
			effective ||= result.effective;
		}
		results.push({
			effective,
			eventId: `evt-${command.idempotencyKey}`,
			idempotencyKey: command.idempotencyKey,
			receipt: `receipt.${command.idempotencyKey}`,
			resultingRevision:
				backend.state.seq === 0 ? 'root' : `r${backend.state.seq}`,
			status: 'recorded',
			verification: 'verified',
			verificationReason: null,
		});
	}
	return {
		results,
		state: wireState(backend, policy, batch.identityToken !== undefined),
	};
};

/** The age a request names, widened to the release's cells (§3.1). */
const ageOf = function ageOf(search: URLSearchParams): AgeInput | null {
	const raw = search.get('age');
	if (raw === null) {
		return 'unknown';
	}
	const parsed = parseAgeParam(raw);
	return parsed === null ? null : ageCell(parsed, AGE_BOUNDS);
};

/**
 * Applies the page's vendor list, place and pack release. A change keeps
 * the visitor's state (a policy update: the banner comes back only for
 * what is new) unless the page asks for a new visitor.
 */
const configure = function configure(
	scenario: Scenario,
	request: ConfigureRequest
) {
	const backend = backendFor(scenario);
	const config: ProjectConfig = {
		iab: request.iab,
		packs: { ukNoticeFloor: request.ukNoticeFloor },
		presentation: request.presentation,
		// Any catalogue key: the showcase's tools need not be the scenario's.
		services: servicesFromKeys(request.keys),
	};
	const place =
		scenario.places.find((p) => p.territory === request.place)?.territory ??
		(request.place === 'unknown' ? 'unknown' : backend.place);
	const key = keyOf(config, place);
	const changed = key !== backend.configKey;
	if (changed) {
		backend.artifact = artifactFor(config);
		backend.config = config;
		backend.configKey = key;
		backend.place = place;
		backend.publishes += 1;
	}
	if (request.newVisitor) {
		backend.state = initialState();
		backend.calls = [];
		backend.publishes = 0;
		backend.visitor = crypto.randomUUID();
	}
	return {
		artifact: backend.artifact.digest,
		changed,
		publishes: backend.publishes,
		visitor: backend.visitor,
	};
};

const ok = (body: unknown): MockResponse => ({ body, status: 200 });
const notFound: MockResponse = { body: { code: 'not_found' }, status: 404 };

/**
 * Answers one request, or returns `null` for a path the mock does not own.
 */
// oxlint-disable-next-line complexity -- One switch over the mock's routes.
export const handleMockRequest = function handleMockRequest(
	method: string,
	url: URL,
	body: unknown,
	/** The `x-sandbox-visitor` header: which visitor the page's SDK serves. */
	visitor?: string
): MockResponse | null {
	if (url.pathname.startsWith('/demo/beacon/')) {
		return ok({ at: new Date().toISOString(), sent: true });
	}
	const match =
		/^\/mock\/(?<id>[^/]+)\/(?<group>v1\/consent|_sandbox)\/(?<route>[a-z-]+)$/u.exec(
			url.pathname
		);
	if (!match?.groups) {
		return url.pathname.startsWith('/mock/') ? notFound : null;
	}
	const { id, group, route } = match.groups;
	const scenario = scenarioById(id);
	if (!scenario) {
		return notFound;
	}
	const backend = backendFor(scenario);
	// A choice from a visitor the page has since replaced (still in flight
	// when the setup changed) is not this visitor's: refuse it before it
	// reaches the log or the state. Only writes: a read from another tab
	// is harmless. 422 is a status the SDK drops instead of retrying.
	if (
		group === 'v1/consent' &&
		route === 'commands' &&
		visitor !== undefined &&
		visitor !== backend.visitor
	) {
		return { body: { code: 'stale_visitor' }, status: 422 };
	}
	if (group === 'v1/consent') {
		backend.calls.push(route ?? '');
	}
	switch (`${method} ${group}/${route}`) {
		case 'GET v1/consent/init': {
			const age = ageOf(url.searchParams);
			if (age === null) {
				return { body: { code: 'invalid_request' }, status: 400 };
			}
			// A read from a replaced visitor (another tab) must not change the
			// age the current visitor's choices are applied under.
			if (visitor === undefined || visitor === backend.visitor) {
				backend.lastAge = age;
			}
			return ok(
				initBody(
					backend.artifact,
					backend.config,
					backend.place,
					age,
					iso(Date.now()),
					url.searchParams.get('lang')
				)
			);
		}
		case 'POST v1/consent/state':
			return ok({
				state: wireState(
					backend,
					policyOf(backend, backend.lastAge),
					(body as V3StateRequest | undefined)?.identityToken !== undefined
				),
			});
		case 'POST v1/consent/impressions':
			return ok({});
		case 'GET v1/consent/wording':
			return ok(wordingFor(backend.config, url.searchParams.get('lang')));
		case 'POST v1/consent/commands': {
			return ok(commands(backend, body as V3CommandBatch));
		}
		case 'GET v1/consent/manifest':
			return ok(manifestFor(backend.artifact, backend.config, [backend.place]));
		case 'POST _sandbox/configure':
			return ok(configure(scenario, body as ConfigureRequest));
		case 'GET _sandbox/state':
			return ok({
				artifact: backend.artifact.digest,
				calls: backend.calls,
				place: backend.place,
				publishes: backend.publishes,
				state: wireState(backend, policyOf(backend, backend.lastAge), false),
			});
		default:
			return notFound;
	}
};
