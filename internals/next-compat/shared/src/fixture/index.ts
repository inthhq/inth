/**
 * In-process schema-3 stand-in for the Inth consent backend, backed by the
 * platform's published default-project fixture
 * (`internals/fixtures/platform-default-project`).
 *
 * @remarks
 * Every fixture and compatibility app mounts these handlers under `/api/inth`
 * so the suites can assert what the backend saw (forwarded geo headers,
 * request counts) and exercise real accept, reject, preference save and
 * revocation flows without a network dependency. Handlers use only Web
 * `Request`/`Response` types and public `@inth/sdk` subpaths so they work
 * identically in the acceptance harness and in the packed Next.js
 * compatibility cells.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { COUNTRY_HEADERS, REGION_HEADERS } from '@inth/sdk/schema/geo';
import {
	emptyV3State,
	parseAgeParam,
	parseV3CommandBatch,
	parseV3ImpressionRequest,
	parseV3Manifest,
	parseV3Wording,
	V3_ENVELOPE_BODY_MAX_BYTES,
	V3_IMPRESSION_MAX_BYTES,
	V3_ROUTES,
} from '@inth/sdk/schema/v3';
import type {
	V3AgeInput,
	V3CommandBatch,
	V3CommandResult,
	V3CommandsResponse,
	V3InitOutput,
	V3Manifest,
	V3Policy,
	V3Scope,
	V3State,
	V3StateRequest,
	V3WireCommand,
	V3Wording,
} from '@inth/sdk/schema/v3';
import { initFromManifest, lookupManifest } from '@inth/sdk/session';

/**
 * The schema-3 manifest payload returned by the fixture backend.
 */
export type CompatManifest = V3Manifest;

export interface RecordedInitRequest {
	receivedAt: number;
	headers: Record<string, string>;
	countryCode: string;
}

const NO_STORE = { 'cache-control': 'no-store' } as const;
const ONE_MINUTE_MS = 60_000;
const FIFTEEN_MINUTES_MS = 15 * 60_000;

const trimLeadingSlash = (route: string): string => route.replace(/^\/+/u, '');

const ROUTE_INIT = trimLeadingSlash(V3_ROUTES.init);
const ROUTE_MANIFEST = trimLeadingSlash(V3_ROUTES.manifest);
const ROUTE_WORDING = trimLeadingSlash(V3_ROUTES.wording);
const ROUTE_STATE = trimLeadingSlash(V3_ROUTES.state);
const ROUTE_COMMANDS = trimLeadingSlash(V3_ROUTES.commands);
const ROUTE_IMPRESSIONS = trimLeadingSlash(V3_ROUTES.impressions);

const findPlatformFixtureDir = function findPlatformFixtureDir(): string {
	const starts = [dirname(fileURLToPath(import.meta.url)), process.cwd()];
	for (const start of starts) {
		let current = start;
		for (;;) {
			for (const candidate of [
				join(current, '.compat-shared', 'platform-default-project'),
				join(current, 'platform-default-project'),
				join(current, 'internals', 'fixtures', 'platform-default-project'),
			]) {
				if (existsSync(join(candidate, 'manifest.json'))) {
					return candidate;
				}
			}
			const parent = dirname(current);
			if (parent === current) {
				break;
			}
			current = parent;
		}
	}
	throw new Error(
		'Could not locate platform-default-project fixture (manifest.json)'
	);
};

interface LoadedFixture {
	manifest: V3Manifest;
	manifestIssuedAtMs: number;
	manifestValidDurationMs: number | null;
	wording: V3Wording;
}

let cachedFixture: LoadedFixture | undefined;

const loadFixture = function loadFixture(): LoadedFixture {
	if (cachedFixture !== undefined) {
		return cachedFixture;
	}
	const directory = findPlatformFixtureDir();
	const manifest = parseV3Manifest(
		JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8'))
	);
	const initDE = JSON.parse(
		readFileSync(join(directory, 'init.DE.json'), 'utf8')
	) as { wording: unknown };
	const wording = parseV3Wording(initDE.wording);
	const manifestIssuedAtMs = Date.parse(manifest.issuedAt);
	const manifestValidDurationMs =
		manifest.validUntil === null
			? null
			: Math.max(0, Date.parse(manifest.validUntil) - manifestIssuedAtMs);
	cachedFixture = {
		manifest,
		manifestIssuedAtMs,
		manifestValidDurationMs,
		wording,
	};
	return cachedFixture;
};

const recordedInitRequests: RecordedInitRequest[] = [];
const recordedManifestRequests: RecordedInitRequest[] = [];

interface SubjectRecord {
	seq: number;
	state: V3State;
	results: Map<string, { digest: string; result: V3CommandResult }>;
}

const subjects = new Map<string, SubjectRecord>();

const getSubject = function getSubject(subjectId: string): SubjectRecord {
	let record = subjects.get(subjectId);
	if (record === undefined) {
		record = { results: new Map(), seq: 0, state: emptyV3State() };
		subjects.set(subjectId, record);
	}
	return record;
};

const pickHeader = function pickHeader(
	headers: Headers,
	names: readonly string[]
): string | undefined {
	for (const name of names) {
		const value = headers.get(name)?.trim();
		if (value) {
			return value;
		}
	}
	return undefined;
};

/**
 * Resolves the ISO territory code (`DE`, `US-CA`, `JP`, …) from geo headers,
 * defaulting to `'DE'` when no country header is present.
 */
export const resolveTerritory = function resolveTerritory(
	headers: Headers
): string {
	const country = pickHeader(headers, COUNTRY_HEADERS);
	if (!country) {
		return 'DE';
	}
	const upperCountry = country.toUpperCase();
	if (upperCountry.includes('-')) {
		return upperCountry;
	}
	const region = pickHeader(headers, REGION_HEADERS);
	return region ? `${upperCountry}-${region.toUpperCase()}` : upperCountry;
};

const toRecord = function toRecord(headers: Headers): Record<string, string> {
	const record: Record<string, string> = {};
	headers.forEach((value, key) => {
		record[key] = value;
	});
	return record;
};

const packsForPolicy = function packsForPolicy(policy: V3Policy): string[] {
	const packs = new Set<string>();
	for (const constraint of policy.constraints) {
		packs.add(constraint.pack);
	}
	for (const right of policy.rights) {
		packs.add(right.pack);
	}
	return [...packs].sort();
};

const errorResponse = function errorResponse(
	status: number,
	code: string,
	message: string
): Response {
	return Response.json(
		{ error: { code, message }, requestId: 'req-fixture' },
		{ headers: NO_STORE, status }
	);
};

export interface BuildInitOptions {
	age?: V3AgeInput;
	hasBootstrap?: boolean;
	now?: number;
}

/**
 * Builds a schema-3 `/v1/consent/init` payload from the platform
 * default-project fixture for `territory`, restamping `serverTime` and
 * `resolution.at`.
 */
export const buildInitResponse = function buildInitResponse(
	territory: string,
	options: BuildInitOptions = {}
): V3InitOutput {
	const { manifest, wording } = loadFixture();
	const now = options.now ?? Date.now();
	const age = options.age ?? 'unknown';
	const policyHash = lookupManifest(manifest, territory, age);
	if (policyHash === null || !(policyHash in manifest.policies)) {
		throw new RangeError(
			`Platform default-project fixture has no policy for territory "${territory}"`
		);
	}
	const policy = manifest.policies[policyHash] as V3Policy;
	const nowIso = new Date(now).toISOString();
	return structuredClone(
		initFromManifest(manifest, {
			policyHash,
			resolution: {
				age: {
					input: age,
					source: age === 'unknown' ? 'none' : 'site',
				},
				at: nowIso,
				packs: packsForPolicy(policy),
				place: {
					source: 'cdn',
					territory,
				},
				registration: options.hasBootstrap ? 'unknown' : 'none',
			},
			serverTime: nowIso,
			wording,
		})
	);
};

/**
 * Builds a schema-3 `/v1/consent/manifest` payload from the platform
 * default-project fixture, restamping `issuedAt` (and `validUntil` when
 * non-null).
 */
export const buildManifestResponse = function buildManifestResponse(
	now = Date.now()
): CompatManifest {
	const { manifest, manifestValidDurationMs } = loadFixture();
	const issuedAtMs = now - ONE_MINUTE_MS;
	return {
		...structuredClone(manifest),
		issuedAt: new Date(issuedAtMs).toISOString(),
		validUntil:
			manifestValidDurationMs === null
				? null
				: new Date(issuedAtMs + manifestValidDurationMs).toISOString(),
	};
};

/**
 * Builds a schema-3 `/v1/consent/wording` payload from the platform
 * default-project fixture.
 */
export const buildWordingResponse = function buildWordingResponse(): V3Wording {
	return structuredClone(loadFixture().wording);
};

const isRestrictiveAction = (action: V3WireCommand['action']): boolean =>
	action === 'refuse' ||
	action === 'withdraw' ||
	action === 'object' ||
	action === 'opt-out' ||
	action === 'limit' ||
	action === 'signal';

const projectState = function projectState(
	state: V3State,
	identified: boolean
): V3State {
	const copy = structuredClone(state);
	if (!identified) {
		copy.revisions['known-person'] = 'root';
		copy.adapters['known-person'] = [];
	}
	return copy;
};

const grantActorOf = (
	actorType: V3WireCommand['actor']['type']
): 'subject' | 'guardian' | 'agent' => {
	if (actorType === 'guardian' || actorType === 'agent') {
		return actorType;
	}
	return 'subject';
};

const purposeForOperation = function purposeForOperation(
	policy: V3Policy,
	operation: string
): V3State['grants'][number]['purpose'] {
	if (operation.startsWith('purpose:')) {
		return operation.slice(
			'purpose:'.length
		) as V3State['grants'][number]['purpose'];
	}
	return (
		policy.operations.find((op) => op.id === operation)?.purpose ??
		'functionality'
	);
};

interface DecisionEntry {
	activity?: V3State['grants'][number]['activity'];
	operation: string;
	purpose: V3State['grants'][number]['purpose'];
}

const compareStrings = (a: string, b: string): number => {
	if (a < b) {
		return -1;
	}
	return a > b ? 1 : 0;
};

const commandDecisions = function commandDecisions(
	command: V3WireCommand,
	policy: V3Policy
): DecisionEntry[] {
	if (command.decisions && command.decisions.length > 0) {
		return command.decisions.map((d) => {
			const entry: DecisionEntry = {
				operation: d.operation,
				purpose: d.purpose,
			};
			if (d.activity !== undefined) {
				entry.activity = d.activity;
			}
			return entry;
		});
	}
	if (command.target.startsWith('purpose:')) {
		return [
			{
				operation: command.target,
				purpose: command.target.slice(
					'purpose:'.length
				) as V3State['grants'][number]['purpose'],
			},
		];
	}
	if (command.target.startsWith('operation:')) {
		const operation = command.target.slice('operation:'.length);
		return [
			{
				operation,
				purpose: purposeForOperation(policy, operation),
			},
		];
	}
	return [];
};

const applyAdapters = function applyAdapters(
	state: V3State,
	scope: V3Scope,
	command: V3WireCommand
): void {
	if (!command.adapters || command.adapters.length === 0) {
		return;
	}
	const existing = new Map(
		state.adapters[scope].map((item) => [item.kind, item])
	);
	for (const adapter of command.adapters) {
		existing.set(adapter.kind, {
			kind: adapter.kind,
			nativeInput: adapter.nativeInput,
			output: adapter.output,
			version: adapter.version,
		});
	}
	state.adapters[scope] = [...existing.values()].sort((a, b) =>
		compareStrings(a.kind, b.kind)
	);
};

const applyGpcBindings = function applyGpcBindings(
	record: SubjectRecord,
	bindings: readonly {
		activity: V3State['signals'][number]['activity'];
		right: string;
	}[],
	occurredAt: string,
	requestId: string
): boolean {
	let changed = false;
	for (const binding of bindings) {
		const existing = record.state.signals.find(
			(s) => s.activity === binding.activity && s.right === binding.right
		);
		if (existing && existing.status !== 'clear') {
			continue;
		}
		changed = true;
		record.seq += 1;
		const revision = `r${record.seq}`;
		const entry: V3State['signals'][number] = {
			activity: binding.activity,
			firstSeenAt: occurredAt,
			optedBackInAt: null,
			optedBackInRevision: null,
			requestId,
			right: binding.right,
			scope: 'device',
			seq: record.seq,
			signal: 'gpc',
			status: 'active',
		};
		if (existing) {
			const idx = record.state.signals.indexOf(existing);
			record.state.signals[idx] = entry;
		} else {
			record.state.signals.push(entry);
		}
		record.state.revision = revision;
		record.state.revisions.device = revision;
	}
	return changed;
};

const applyGrantCommand = function applyGrantCommand(
	state: V3State,
	command: V3WireCommand,
	policy: V3Policy,
	seq: number,
	eventId: string
): void {
	const { scope } = command;
	const entries = commandDecisions(command, policy);
	const actor = grantActorOf(command.actor.type);
	for (const entry of entries) {
		state.grants = state.grants.filter(
			(g) =>
				!(
					g.scope === scope &&
					g.operation === entry.operation &&
					g.activity === entry.activity &&
					g.actor === actor
				)
		);
		const grant: V3State['grants'][number] = {
			actor,
			at: command.occurredAt,
			eventId,
			legacy: false,
			operation: entry.operation,
			purpose: entry.purpose,
			requestId: command.requestId,
			scope,
			seq,
		};
		if (entry.activity !== undefined) {
			grant.activity = entry.activity;
		}
		state.grants.push(grant);
		state.refusals = state.refusals.filter(
			(r) =>
				!(
					r.scope === scope &&
					r.operation === entry.operation &&
					r.activity === entry.activity
				)
		);
	}
};

const applyRefuseCommand = function applyRefuseCommand(
	state: V3State,
	command: V3WireCommand,
	policy: V3Policy,
	seq: number,
	eventId: string
): void {
	const { scope } = command;
	const entries = commandDecisions(command, policy);
	for (const entry of entries) {
		const isPurpose = entry.operation.startsWith('purpose:');
		state.grants = state.grants.filter((g) => {
			if (g.scope !== scope) {
				return true;
			}
			if (entry.activity !== undefined) {
				return !(
					g.operation === entry.operation && g.activity === entry.activity
				);
			}
			if (isPurpose) {
				return g.purpose !== entry.purpose && g.operation !== entry.operation;
			}
			return g.operation !== entry.operation;
		});
		const refusal: V3State['refusals'][number] = {
			at: command.occurredAt,
			eventId,
			migratedVendorDenial: false,
			operation: entry.operation,
			purpose: entry.purpose,
			requestId: command.requestId,
			scope,
			seq,
		};
		if (entry.activity !== undefined) {
			refusal.activity = entry.activity;
		}
		state.refusals.push(refusal);
	}
};

const applyOptOutCommand = function applyOptOutCommand(
	state: V3State,
	command: V3WireCommand,
	seq: number,
	eventId: string
): void {
	const { scope } = command;
	const rightId = command.target.startsWith('right:')
		? command.target.slice('right:'.length)
		: (command.right ?? '');
	if (!rightId) {
		return;
	}
	state.rights = state.rights.filter(
		(r) => !(r.scope === scope && r.right === rightId)
	);
	state.rights.push({
		eventId,
		exercisedAt: command.occurredAt,
		requestId: command.requestId,
		right: rightId,
		scope,
		seq,
	});
	state.pendingOptBackIns = state.pendingOptBackIns.filter(
		(p) => !(p.right === rightId && p.scope === scope)
	);
};

const applyLiftCommand = function applyLiftCommand(
	state: V3State,
	command: V3WireCommand,
	policy: V3Policy,
	revision: string
): void {
	const { scope } = command;
	if (!command.target.startsWith('right:')) {
		state.objections = state.objections.filter(
			(o) => !(o.scope === scope && o.target === command.target)
		);
		return;
	}
	const rightId = command.target.slice('right:'.length);
	const rightDef = policy.rights.find((r) => r.id === rightId);
	if (rightDef?.twoStepOptBackIn === true && command.step !== 2) {
		state.pendingOptBackIns = state.pendingOptBackIns.filter(
			(p) =>
				!(
					p.right === rightId &&
					p.scope === scope &&
					p.requestId === command.requestId
				)
		);
		state.pendingOptBackIns.push({
			expiresAt: new Date(
				Date.parse(command.occurredAt) + FIFTEEN_MINUTES_MS
			).toISOString(),
			requestId: command.requestId,
			right: rightId,
			scope,
		});
		return;
	}
	state.rights = state.rights.filter(
		(r) => !(r.right === rightId && r.scope === scope)
	);
	state.pendingOptBackIns = state.pendingOptBackIns.filter(
		(p) => !(p.right === rightId && p.scope === scope)
	);
	state.signals = state.signals.map((sig) =>
		sig.right === rightId && sig.scope === scope && sig.status === 'active'
			? {
					...sig,
					optedBackInAt: command.occurredAt,
					optedBackInRevision: revision,
					status: 'opted-back-in',
				}
			: sig
	);
};

const applyWireCommand = function applyWireCommand(
	record: SubjectRecord,
	command: V3WireCommand,
	policy: V3Policy
): V3CommandResult {
	const { state } = record;
	const { scope } = command;

	if (command.action === 'signal') {
		const effective = applyGpcBindings(
			record,
			command.bindings ?? [],
			command.occurredAt,
			command.requestId
		);
		return {
			effective,
			eventId: `evt-${command.idempotencyKey}`,
			idempotencyKey: command.idempotencyKey,
			receipt: `receipt.${command.idempotencyKey}`,
			resultingRevision: state.revision,
			status: 'recorded',
			verification: 'verified',
			verificationReason: null,
		};
	}

	record.seq += 1;
	const { seq } = record;
	const revision = `r${seq}`;
	const eventId = `evt-${command.idempotencyKey}`;

	switch (command.action) {
		case 'grant':
			applyGrantCommand(state, command, policy, seq, eventId);
			break;
		case 'refuse':
		case 'withdraw':
			applyRefuseCommand(state, command, policy, seq, eventId);
			break;
		case 'opt-out':
		case 'limit':
			applyOptOutCommand(state, command, seq, eventId);
			break;
		case 'opt-back-in':
			applyLiftCommand(state, command, policy, revision);
			break;
		case 'object':
			state.objections.push({
				at: command.occurredAt,
				eventId,
				requestId: command.requestId,
				scope,
				seq,
				target: command.target,
			});
			break;
		case 'acknowledge':
			if (command.notice !== undefined) {
				state.notices.push({
					deliveredAt: command.occurredAt,
					scope,
					version: command.notice,
					via: 'acknowledged',
				});
			}
			break;
		default:
			break;
	}

	applyAdapters(state, scope, command);
	state.revision = revision;
	state.revisions[scope] = revision;

	return {
		effective: true,
		eventId,
		idempotencyKey: command.idempotencyKey,
		receipt: `receipt.${command.idempotencyKey}`,
		resultingRevision: revision,
		status: 'recorded',
		verification: 'verified',
		verificationReason: null,
	};
};

export const handleManifest = function handleManifest(
	request: Request
): Response {
	const { manifest } = loadFixture();
	recordedManifestRequests.push({
		countryCode: resolveTerritory(request.headers),
		headers: toRecord(request.headers),
		receivedAt: Date.now(),
	});
	return Response.json(buildManifestResponse(), {
		headers: {
			'cache-control': 'public, s-maxage=300, stale-while-revalidate=86400',
			etag: `"${manifest.artifact.digest}"`,
		},
	});
};

export const handleWording = function handleWording(
	request: Request
): Response {
	const wording = buildWordingResponse();
	const url = new URL(request.url);
	const requestedSet = url.searchParams.get('set');
	if (requestedSet !== null && requestedSet !== wording.templateSet) {
		return errorResponse(
			404,
			'not_found',
			`Unknown wording template set "${requestedSet}"`
		);
	}
	return Response.json(wording, {
		headers: {
			'cache-control': 'public, max-age=31536000, immutable',
		},
	});
};

export const handleInit = function handleInit(request: Request): Response {
	const territory = resolveTerritory(request.headers);
	const url = new URL(request.url);
	const rawAge = url.searchParams.get('age');
	const age = rawAge === null ? 'unknown' : parseAgeParam(rawAge);
	if (age === null) {
		return errorResponse(400, 'invalid_request', 'Invalid age parameter');
	}
	recordedInitRequests.push({
		countryCode: territory,
		headers: toRecord(request.headers),
		receivedAt: Date.now(),
	});
	return Response.json(
		buildInitResponse(territory, {
			age,
			hasBootstrap: url.searchParams.has('b'),
		}),
		{ headers: NO_STORE }
	);
};

export const handleState = async function handleState(
	request: Request
): Promise<Response> {
	let body: Partial<V3StateRequest>;
	try {
		body = (await request.json()) as Partial<V3StateRequest>;
	} catch {
		return errorResponse(400, 'invalid_request', 'Invalid JSON body');
	}
	if (typeof body.subjectId !== 'string' || body.subjectId.length === 0) {
		return errorResponse(400, 'invalid_request', 'Missing subjectId');
	}
	const record = getSubject(body.subjectId);
	return Response.json(
		{ state: projectState(record.state, body.identityToken !== undefined) },
		{ headers: NO_STORE }
	);
};

const applyBatchGpcSignals = function applyBatchGpcSignals(
	request: Request,
	parsed: V3CommandBatch,
	activePolicy: V3Policy,
	record: SubjectRecord
): void {
	const gpcPresent =
		request.headers.get('sec-gpc') === '1' ||
		parsed.observedSignals.includes('gpc');
	if (!gpcPresent || activePolicy.signals.length === 0) {
		return;
	}
	const covered = new Set(
		parsed.commands
			.filter((c) => c.action === 'signal')
			.flatMap((c) => (c.bindings ?? []).map((b) => `${b.activity}|${b.right}`))
	);
	const own = activePolicy.signals
		.filter(
			(s) => s.signal === 'gpc' && !covered.has(`${s.activity}|${s.right}`)
		)
		.map((s) => ({ activity: s.activity, right: s.right }));
	if (own.length > 0) {
		applyGpcBindings(
			record,
			own,
			new Date().toISOString(),
			`server-signal-${record.seq + 1}`
		);
	}
};

const parseCommandBatchRequest = async function parseCommandBatchRequest(
	request: Request
): Promise<V3CommandBatch | Response> {
	let raw: unknown;
	try {
		raw = await request.json();
	} catch {
		return errorResponse(400, 'invalid_request', 'Invalid JSON body');
	}
	try {
		const parsed = parseV3CommandBatch(raw);
		if (
			parsed.envelopeBody !== undefined &&
			Buffer.byteLength(JSON.stringify(parsed.envelopeBody), 'utf8') >
				V3_ENVELOPE_BODY_MAX_BYTES
		) {
			return errorResponse(422, 'invalid_request', 'envelope-body-too-large');
		}
		return parsed;
	} catch {
		return errorResponse(400, 'invalid_request', 'Invalid command batch');
	}
};

export const handleCommands = async function handleCommands(
	request: Request
): Promise<Response> {
	const parsed = await parseCommandBatchRequest(request);
	if (parsed instanceof Response) {
		return parsed;
	}
	const { manifest } = loadFixture();
	const policy = manifest.policies[parsed.shown.policy];
	const stale =
		parsed.shown.artifact !== manifest.artifact.digest || policy === undefined;
	if (
		stale &&
		!parsed.commands.some((cmd) => isRestrictiveAction(cmd.action))
	) {
		return errorResponse(422, 'invalid_request', 'stale-view');
	}
	const fallbackPolicy = Object.values(manifest.policies)[0] as V3Policy;
	const activePolicy = policy ?? fallbackPolicy;
	const record = getSubject(parsed.subjectId);

	for (const command of parsed.commands) {
		const digest = JSON.stringify(command);
		const prior = record.results.get(command.idempotencyKey);
		if (prior && prior.digest !== digest) {
			return errorResponse(409, 'conflict', 'Idempotency key conflict');
		}
	}

	applyBatchGpcSignals(request, parsed, activePolicy, record);

	const results: V3CommandResult[] = [];
	for (const command of parsed.commands) {
		const digest = JSON.stringify(command);
		const prior = record.results.get(command.idempotencyKey);
		if (prior) {
			results.push(
				prior.result.status === 'refused'
					? prior.result
					: { ...prior.result, status: 'replayed' }
			);
			continue;
		}
		if (stale && !isRestrictiveAction(command.action)) {
			results.push({
				code: 'stale-view',
				idempotencyKey: command.idempotencyKey,
				status: 'refused',
			});
			continue;
		}
		const result = applyWireCommand(record, command, activePolicy);
		record.results.set(command.idempotencyKey, { digest, result });
		results.push(result);
	}

	const response: V3CommandsResponse = {
		results,
		state: projectState(record.state, parsed.identityToken !== undefined),
	};
	if (stale) {
		response.currentArtifact = manifest.artifact.digest;
	}
	return Response.json(response, { headers: NO_STORE });
};

export const handleImpressions = async function handleImpressions(
	request: Request
): Promise<Response> {
	const rawText = await request.text();
	if (Buffer.byteLength(rawText, 'utf8') > V3_IMPRESSION_MAX_BYTES) {
		return errorResponse(413, 'payload_too_large', 'Impression body too large');
	}
	let body: unknown;
	try {
		body = JSON.parse(rawText);
	} catch {
		return errorResponse(400, 'invalid_request', 'Invalid JSON body');
	}
	try {
		parseV3ImpressionRequest(body);
	} catch {
		return errorResponse(400, 'invalid_request', 'Invalid impression body');
	}
	return new Response(null, { headers: NO_STORE, status: 204 });
};

export const handleRecords = async function handleRecords(
	request: Request
): Promise<Response> {
	const body = (await request.json().catch(() => ({}))) as {
		subjectId?: string;
	};
	return Response.json(
		{
			recordId: '0193e5a8-8a00-7d3a-9b1c-6e3f8a0b1c2d',
			subjectId: body.subjectId ?? '0193e5a8-6f00-7c3a-8a1b-5d2e7f9a0b1c',
		},
		{ headers: NO_STORE }
	);
};

/**
 * Diagnostics endpoint: `GET /api/inth/__compat/requests` lists what `/init`
 * and `/manifest` received, `DELETE` clears the log between tests.
 */
export const handleDiagnostics = function handleDiagnostics(
	request: Request
): Response {
	if (request.method === 'DELETE') {
		recordedInitRequests.length = 0;
		recordedManifestRequests.length = 0;
		return Response.json({ ok: true }, { headers: NO_STORE });
	}
	return Response.json(
		{
			initRequests: recordedInitRequests,
			manifestRequests: recordedManifestRequests,
		},
		{ headers: NO_STORE }
	);
};

/**
 * Routes a request by the path segments after `/api/inth`.
 */
export const handleFixtureRequest = function handleFixtureRequest(
	request: Request,
	segments: string[]
): Promise<Response> | Response {
	const path = segments.join('/');
	if (path === ROUTE_INIT && request.method === 'GET') {
		return handleInit(request);
	}
	if (path === ROUTE_MANIFEST && request.method === 'GET') {
		return handleManifest(request);
	}
	if (path === ROUTE_WORDING && request.method === 'GET') {
		return handleWording(request);
	}
	if (path === ROUTE_STATE && request.method === 'POST') {
		return handleState(request);
	}
	if (path === ROUTE_COMMANDS && request.method === 'POST') {
		return handleCommands(request);
	}
	if (path === ROUTE_IMPRESSIONS && request.method === 'POST') {
		return handleImpressions(request);
	}
	if (path === 'v1/consent/records' && request.method === 'POST') {
		return handleRecords(request);
	}
	if (path === 'v1/consent/sessions' && request.method === 'POST') {
		return new Response(null, { headers: NO_STORE, status: 204 });
	}
	if (path === '__compat/requests') {
		return handleDiagnostics(request);
	}
	if (path === '__compat/embed' && request.method === 'GET') {
		// A stand-in for a third-party embed behind `ConsentGate`. The suite
		// counts the browser's requests for it.
		return new Response('<!doctype html><p>Gated embed</p>', {
			headers: { ...NO_STORE, 'content-type': 'text/html; charset=utf-8' },
		});
	}
	return Response.json(
		{ error: `unhandled ${request.method} /${path}` },
		{
			headers: NO_STORE,
			status: 404,
		}
	);
};
