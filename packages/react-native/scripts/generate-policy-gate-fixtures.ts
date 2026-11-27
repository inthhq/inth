/**
 * Generates `packages/native-protocol/policy-gate/cases.json`, the inputs the
 * Swift and Kotlin pre-JS gate ports run (impl/sdk.md §4.7).
 *
 * The conformance suite is `packages/policy-packs/vectors/gate.json`. Its
 * inputs are compile inputs and acts, which only the TypeScript engine can
 * turn into a policy and a session state, and the native ports carry `gate`
 * alone. So each vector is expanded here into what the gate itself reads: the
 * resolved policy, the reduced state and the deliveries `runGate` builds. The
 * native tests run those inputs and compare with the vector's own `expected`,
 * read from `gate.json`, and with the full `GateResult` below.
 *
 * Supplementary cases mutate a vector's policy or state to reach the gate
 * branches the vectors leave out (deadlines, invalidation, migrated denials,
 * separate grants, semantics, dedupe, notice repeat, scope). Their expected
 * output is the TypeScript gate's.
 *
 * ```bash
 * bun run --cwd packages/react-native generate:policy-gate-fixtures
 * ```
 */

import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { compile } from '../../policy-packs/src/compile';
import { allows, gate, noticeKind } from '../../policy-packs/src/gate';
import type { Deliveries, GateInput } from '../../policy-packs/src/gate';
import { resolve as resolvePolicy } from '../../policy-packs/src/resolve';
import { initialState, reduceState } from '../../policy-packs/src/state';
import type { SessionState } from '../../policy-packs/src/state';
import { policyTemplateSet } from '../../policy-packs/src/templates';
import {
	accessesDevice,
	artifactFor,
	AT,
	pack,
	rule,
	T0,
} from '../../policy-packs/src/testing';
import type { GateVectorInput } from '../../policy-packs/src/testing/vectors';
import type {
	Activity,
	OperationKey,
	ResolvedPolicy,
} from '../../policy-packs/src/types';
import { ACTIVITIES } from '../../policy-packs/src/vocabulary';

const here = dirname(fileURLToPath(import.meta.url));
const repository = resolve(here, '../../..');

export const VECTORS_PATH = resolve(
	repository,
	'packages/policy-packs/vectors/gate.json'
);
export const CASES_PATH = resolve(
	repository,
	'packages/native-protocol/policy-gate/cases.json'
);

/** The part of `SessionState` the gate reads. */
interface GateState {
	grants: SessionState['grants'];
	refusals: SessionState['refusals'];
	rights: SessionState['rights'];
	objections: SessionState['objections'];
	signals: SessionState['signals'];
}

interface NativeGateInput {
	at: string;
	operations: OperationKey[];
	policy: Omit<ResolvedPolicy, 'explain'>;
	state: GateState;
	delivered: Deliveries;
	scope?: 'device' | 'known-person';
	semantics?: string[];
}

interface NativeGateCase {
	name: string;
	source: 'vector' | 'supplementary';
	input: NativeGateInput;
	expected: {
		gates: Record<OperationKey, ReturnType<typeof gate>>;
		allows: Record<Activity, boolean>;
	};
}

interface VectorFile {
	engine: string;
	cases: { name: string; input: GateVectorInput; expected: unknown }[];
}

const gateState = (state: SessionState): GateState => ({
	grants: state.grants,
	objections: state.objections,
	refusals: state.refusals,
	rights: state.rights,
	signals: state.signals,
});

/** What `runGate` in `@inth/policy-packs/testing` hands the gate. */
const expandVector = function expandVector(
	input: GateVectorInput
): NativeGateInput {
	const result = compile(input.compile);
	if (!result.ok) {
		throw new Error(`compile failed: ${JSON.stringify(result.errors)}`);
	}
	const { explain: _explain, ...policy } = resolvePolicy(result.artifact, {
		age: input.age,
		at: input.at,
		place: input.place,
		templateSet: input.templateSet ?? null,
	});
	const state = reduceState(input.acts, { policy }, initialState());
	return {
		at: input.at,
		delivered: {
			notices: Object.fromEntries(
				policy.notices
					.filter(
						(n) =>
							n.scope === 'device' &&
							input.delivered.notices.includes(noticeKind(n))
					)
					.map((n) => [n.version, input.at])
			),
			objectionRoutes: [...input.delivered.objectionRoutes],
		},
		operations: [...input.operations],
		policy,
		state: gateState(state),
	};
};

const evaluate = function evaluate(
	name: string,
	source: NativeGateCase['source'],
	raw: NativeGateInput
): NativeGateCase {
	// Round-trip so the expected output is what a JSON reader gets.
	const input = JSON.parse(JSON.stringify(raw)) as NativeGateInput;
	const gateInput: GateInput = {
		at: input.at,
		delivered: input.delivered,
		policy: input.policy as ResolvedPolicy,
		state: { ...initialState(), ...input.state },
	};
	if (input.scope !== undefined) {
		gateInput.scope = input.scope;
	}
	if (input.semantics !== undefined) {
		gateInput.semantics = input.semantics;
	}
	return {
		expected: {
			allows: Object.fromEntries(
				ACTIVITIES.map((a) => [a, allows(a, gateInput)])
			) as Record<Activity, boolean>,
			gates: Object.fromEntries(
				input.operations.map((key) => [key, gate(key, gateInput)])
			),
		},
		input,
		name,
		source,
	};
};

type Mutation = (input: NativeGateInput) => NativeGateInput;

const derive = (base: NativeGateInput, mutate: Mutation): NativeGateInput =>
	mutate(structuredClone(base));

const grant = (
	seq: number,
	target: OperationKey,
	at: string,
	extra: Partial<SessionState['grants'][number]> = {}
): SessionState['grants'][number] => ({
	at,
	by: 'subject',
	requestId: `g-${seq}`,
	scope: 'device',
	seq,
	target,
	...extra,
});

const refusal = (
	seq: number,
	target: OperationKey,
	at: string,
	extra: Partial<SessionState['refusals'][number]> = {}
): SessionState['refusals'][number] => ({
	at,
	requestId: `r-${seq}`,
	scope: 'device',
	seq,
	target,
	...extra,
});

const emptyState = (): GateState => ({
	grants: [],
	objections: [],
	refusals: [],
	rights: [],
	signals: [],
});

const supplementary = function supplementary(
	vectors: ReadonlyMap<string, NativeGateInput>
): [string, NativeGateInput][] {
	const xt = vectors.get('consent-granted-right-exercised');
	const france = vectors.get('objection-lifted');
	const ca = vectors.get('gpc-signal');
	if (!xt || !france || !ca) {
		throw new Error('gate.json no longer has the vectors these cases mutate');
	}
	const marketingGrant = (input: NativeGateInput, at: string) => {
		input.state = {
			...emptyState(),
			grants: [grant(1, 'purpose:marketing', at)],
		};
		return input;
	};
	return [
		[
			'consent-max-next-change',
			derive(xt, (input) => {
				input.policy.duties.consentMax = ['P13M', 'P1Y'];
				return marketingGrant(input, '2026-05-01T00:00:04.250Z');
			}),
		],
		[
			'consent-max-month-end-fraction',
			derive(xt, (input) => {
				input.policy.duties.consentMax = ['P1M', 'P40DT2H30M'];
				input.at = '2026-02-01T00:00:00Z';
				return marketingGrant(input, '2026-01-31T10:00:00.000123Z');
			}),
		],
		[
			'consent-max-expired',
			derive(xt, (input) => {
				input.policy.duties.consentMax = ['P13M', 'P1Y'];
				input.at = '2027-05-01T00:00:04.250Z';
				return marketingGrant(input, '2026-05-01T00:00:04.250Z');
			}),
		],
		[
			'consent-max-past-9999',
			derive(xt, (input) => {
				input.policy.duties.consentMax = ['P10000Y', 'P99999999999999999999D'];
				return marketingGrant(input, '2026-05-01T00:00:04Z');
			}),
		],
		[
			'grants-invalidated',
			derive(xt, (input) => {
				input.policy.duties.invalidateGrantsBefore = {
					marketing: '2026-05-01T00:00:04Z',
				};
				input.policy.duties.consentMax = ['P1Y'];
				return marketingGrant(input, '2026-05-01T00:00:04Z');
			}),
		],
		[
			'vendors-choice',
			derive(xt, (input) => {
				input.policy.duties.vendors = 'choice';
				return marketingGrant(input, '2026-05-01T00:00:04Z');
			}),
		],
		[
			'refused-after-grant',
			derive(xt, (input) => {
				input.state = {
					...emptyState(),
					grants: [
						grant(1, 'purpose:marketing', '2026-05-01T00:00:01Z'),
						grant(3, 'ads', '2026-05-01T00:00:03Z'),
					],
					refusals: [
						refusal(2, 'purpose:marketing', '2026-05-01T00:00:02Z'),
						refusal(4, 'ads', '2026-05-01T00:00:04Z', {
							activity: 'device-access',
							purpose: 'marketing',
						}),
					],
				};
				return input;
			}),
		],
		[
			'migrated-denial',
			derive(xt, (input) => {
				input.operations = ['ads', 'purpose:marketing', 'purpose:experience'];
				input.state = {
					...emptyState(),
					grants: [
						grant(2, 'purpose:marketing', '2026-05-01T00:00:02Z'),
						grant(3, 'purpose:experience', '2026-05-01T00:00:03Z'),
					],
					refusals: [
						refusal(1, 'ads', '2026-05-01T00:00:01Z', { migrated: true }),
						refusal(4, 'purpose:experience', '2026-04-01T00:00:00Z', {
							migrated: true,
						}),
					],
				};
				return input;
			}),
		],
		[
			'migrated-denial-cleared',
			derive(xt, (input) => {
				input.state = {
					...emptyState(),
					grants: [grant(2, 'ads', '2026-05-01T00:00:02Z')],
					refusals: [
						refusal(1, 'ads', '2026-05-01T00:00:01Z', { migrated: true }),
					],
				};
				return input;
			}),
		],
		[
			'separate-guardian',
			derive(xt, (input) => {
				input.policy.constraints = input.policy.constraints.map((c) =>
					c.operation === 'ads' && c.requirement === 'consent'
						? { ...c, grantBy: 'guardian', separate: true }
						: c
				);
				input.policy.constraints.push({
					activity: 'device-access',
					grantBy: 'self',
					operation: 'purpose:marketing',
					pack: 'xt',
					purpose: 'marketing',
					requirement: 'consent',
					separate: false,
					sources: ['law'],
				});
				input.state = {
					...emptyState(),
					grants: [
						grant(1, 'ads', '2026-05-01T00:00:01Z', {
							activity: 'device-access',
							purpose: 'marketing',
						}),
						grant(2, 'purpose:marketing', '2026-05-01T00:00:02Z', {
							by: 'guardian',
						}),
						grant(3, 'ads', '2026-05-01T00:00:03Z', {
							activity: 'device-access',
							by: 'guardian',
							purpose: 'measurement',
						}),
					],
				};
				return input;
			}),
		],
		[
			'separate-granted',
			derive(xt, (input) => {
				input.policy.constraints = input.policy.constraints.map((c) =>
					c.operation === 'ads' && c.requirement === 'consent'
						? { ...c, separate: true }
						: c
				);
				input.state = {
					...emptyState(),
					grants: [
						grant(1, 'ads', '2026-05-01T00:00:01Z', {
							activity: 'device-access',
							by: 'agent',
							purpose: 'marketing',
						}),
					],
				};
				return input;
			}),
		],
		[
			'prohibited-and-semantics',
			derive(xt, (input) => {
				input.policy.constraints = input.policy.constraints.map((c) =>
					c.operation === 'ads' && c.requirement === 'consent'
						? { ...c, requirement: 'prohibited' }
						: c
				);
				input.policy.operations = input.policy.operations.map((o) =>
					o.key === 'ads'
						? { ...o, requires: ['future-flag', 'two-step-lift'] }
						: o
				);
				input.semantics = ['age-range', 'two-step-lift'];
				input.state = emptyState();
				return input;
			}),
		],
		[
			'restrictions-dedupe',
			derive(ca, (input) => {
				input.operations = ['shop-ads', 'purpose:marketing'];
				input.state = {
					...emptyState(),
					rights: [1, 2, 3].map((seq) => ({
						at: `2026-05-01T00:00:0${seq}Z`,
						kind: seq === 3 ? 'limit' : 'opt-out',
						requestId: `x-${seq}`,
						right: 'us-ca:opt-out-sale',
						scope: seq === 2 ? 'device' : 'known-person',
						seq,
					})),
					signals: [
						{
							activity: 'sale',
							firstSeenAt: '2026-05-01T00:00:04Z',
							requestId: 's-4',
							right: 'us-ca:opt-out-sale',
							scope: 'device',
							seq: 4,
							signal: 'gpc',
						},
						{
							activity: 'sale',
							firstSeenAt: '2026-05-01T00:00:05Z',
							requestId: 's-5',
							right: 'us-ca:opt-out-sale',
							scope: 'known-person',
							seq: 5,
							signal: 'gpc',
						},
						{
							activity: 'share',
							firstSeenAt: '2026-05-01T00:00:06Z',
							requestId: 's-6',
							right: 'us-ca:opt-out-sale',
							scope: 'device',
							seq: 6,
							signal: 'gpc',
						},
						{
							activity: 'sale',
							firstSeenAt: '2026-05-01T00:00:07Z',
							liftedAt: '2026-05-01T00:00:08Z',
							requestId: 's-7',
							right: 'us-ca:opt-out-sale',
							scope: 'device',
							seq: 7,
							signal: 'gpc',
						},
					],
				};
				return input;
			}),
		],
		[
			'notice-repeat-current',
			derive(xt, (input) => {
				input.policy.constraints = input.policy.constraints.map((c) =>
					c.operation === 'ads' && c.requirement === 'consent'
						? { ...c, requirement: 'notice' }
						: c
				);
				input.policy.notices = [
					{
						id: 'xt:first',
						operations: ['ads'],
						placement: 'first-layer',
						scope: 'device',
						version: 'notice:first',
					},
				];
				input.policy.duties.noticeRepeat = ['P6M', 'P200D'];
				input.delivered = {
					notices: { 'notice:first': '2026-01-15T12:00:00.000001Z' },
					objectionRoutes: [],
				};
				input.state = emptyState();
				return input;
			}),
		],
		[
			'notice-repeat-lapsed',
			derive(xt, (input) => {
				input.policy.constraints = input.policy.constraints.map((c) =>
					c.operation === 'ads' && c.requirement === 'consent'
						? { ...c, requirement: 'notice' }
						: c
				);
				input.policy.notices = [
					{
						id: 'xt:first',
						operations: ['ads'],
						placement: 'first-layer',
						scope: 'device',
						version: 'notice:first',
					},
				];
				input.policy.duties.noticeRepeat = ['P6M'];
				input.at = '2026-07-15T12:00:00.000001Z';
				input.delivered = {
					notices: { 'notice:first': '2026-01-15T12:00:00.000001Z' },
					objectionRoutes: [],
				};
				input.state = emptyState();
				return input;
			}),
		],
		[
			'notice-without-version',
			derive(xt, (input) => {
				input.policy.constraints = input.policy.constraints.map((c) =>
					c.operation === 'ads' && c.requirement === 'consent'
						? { ...c, requirement: 'notice' }
						: c
				);
				input.policy.notices = [];
				input.state = emptyState();
				return input;
			}),
		],
		[
			'objectable-synthetic-route',
			derive(france, (input) => {
				input.operations = ['stats', 'purpose:measurement'];
				input.policy.constraints = input.policy.constraints.map((c) =>
					c.operation === 'purpose:measurement'
						? { ...c, requirement: 'objectable' }
						: c
				);
				input.delivered = {
					notices: Object.fromEntries(
						input.policy.notices
							.filter((n) => n.scope === 'device')
							.map((n) => [n.version, input.at])
					),
					objectionRoutes: ['stats'],
				};
				input.state = {
					...emptyState(),
					objections: [
						{
							at: '2026-05-01T00:00:01Z',
							operation: 'purpose:measurement',
							requestId: 'o-1',
							scope: 'device',
							seq: 1,
						},
					],
				};
				return input;
			}),
		],
		[
			'objectable-synthetic-own-route',
			derive(france, (input) => {
				input.operations = ['stats', 'purpose:measurement'];
				input.policy.constraints = input.policy.constraints.map((c) =>
					c.operation === 'purpose:measurement'
						? { ...c, requirement: 'objectable' }
						: c
				);
				input.policy.notices = input.policy.notices.map((n) => ({
					...n,
					id: 'fr:collection',
				}));
				input.policy.duties.noticeAtCollection = true;
				input.delivered = {
					notices: {},
					objectionRoutes: ['purpose:measurement'],
				};
				input.state = emptyState();
				return input;
			}),
		],
		[
			'known-person-scope',
			derive(france, (input) => {
				input.scope = 'known-person';
				input.delivered = {
					notices: Object.fromEntries(
						input.policy.notices
							.filter((n) => n.scope === 'device')
							.map((n) => [n.version, input.at])
					),
					objectionRoutes: [],
				};
				input.state = emptyState();
				return input;
			}),
		],
		[
			'refusal-aged-out-reads-unanswered',
			derive(xt, (input) => {
				input.policy.reaskAfter = 'P6M';
				input.policy.duties.refusalMin = ['P6M'];
				input.at = '2026-12-01T00:00:00Z';
				input.state = {
					...emptyState(),
					refusals: [refusal(1, 'purpose:marketing', '2026-06-01T00:00:00Z')],
				};
				return input;
			}),
		],
		...(() => {
			const appearanceArtifact = artifactFor({
				config: {
					presentation: [
						{
							appearance: {
								buttonRadius: 9999,
								buttonStyle: 'outlined',
								emphasis: 'equal',
								light: {
									border: '#e5e7eb',
									button: '#111827',
									surface: '#ffffff',
									text: '#111827',
									textMuted: '#6b7280',
								},
								radius: 12,
							},
							container: { position: 'start', type: 'card' },
							where: ['XT'],
						},
					],
				},
				coverage: { XT: [{ effective: { from: T0 }, packs: ['xt'] }] },
				packs: [
					pack({
						activities: {
							'device-access': rule('device-access', { default: 'consent' }),
						},
						appliesTo: ['XT'],
						id: 'xt',
						interpretations: [accessesDevice()],
					}),
				],
				services: [
					{
						facts: { accessesDevice: true },
						id: 'ads',
						purpose: 'marketing',
						vendor: 'acme',
					},
				],
			});
			const { explain: _explainApp, ...appearancePolicy } = resolvePolicy(
				appearanceArtifact,
				{ age: 'unknown', at: AT, place: 'XT' }
			);

			const wordingArtifact = artifactFor({
				config: {
					wording: { en: { 'firstLayer.body': 'Shared project body' } },
					wordingOverrides: [
						{
							where: ['DE'],
							wording: { en: { 'firstLayer.title': 'Germany privacy banner' } },
						},
						{
							where: ['US-CA'],
							wording: {
								en: { 'firstLayer.title': 'California privacy notice' },
							},
						},
					],
				},
				coverage: {
					DE: [{ effective: { from: T0 }, packs: ['de'] }],
					'US-CA': [{ effective: { from: T0 }, packs: ['us-ca'] }],
				},
				packs: [
					pack({
						activities: {
							'device-access': rule('device-access', { default: 'notice' }),
						},
						appliesTo: ['DE'],
						id: 'de',
						interpretations: [accessesDevice()],
					}),
					pack({
						activities: {
							'device-access': rule('device-access', { default: 'notice' }),
						},
						appliesTo: ['US-CA'],
						id: 'us-ca',
						interpretations: [accessesDevice()],
					}),
				],
				services: [
					{
						facts: { accessesDevice: true },
						id: 'stats',
						purpose: 'measurement',
						vendor: 'acme',
					},
				],
			});
			const deFirst = resolvePolicy(wordingArtifact, {
				age: 'unknown',
				at: AT,
				place: 'DE',
			});
			const caFirst = resolvePolicy(wordingArtifact, {
				age: 'unknown',
				at: AT,
				place: 'US-CA',
			});
			const combined = {
				...deFirst,
				constraints: [...deFirst.constraints, ...caFirst.constraints],
				rights: [...deFirst.rights, ...caFirst.rights],
			};
			const deSet = policyTemplateSet({
				artifact: wordingArtifact,
				languageDefault: 'en',
				languages: ['en'],
				place: 'DE',
				policy: combined,
			});
			const caSet = policyTemplateSet({
				artifact: wordingArtifact,
				languageDefault: 'en',
				languages: ['en'],
				place: 'US-CA',
				policy: combined,
			});
			const { explain: _explainDe, ...dePolicy } = resolvePolicy(
				wordingArtifact,
				{ age: 'unknown', at: AT, place: 'DE', templateSet: deSet }
			);
			const { explain: _explainCa, ...caPolicy } = resolvePolicy(
				wordingArtifact,
				{ age: 'unknown', at: AT, place: 'US-CA', templateSet: caSet }
			);
			const deNotice = dePolicy.notices.find(
				(n) => n.scope === 'device' && noticeKind(n) === 'first-layer'
			);
			const caNotice = caPolicy.notices.find(
				(n) => n.scope === 'device' && noticeKind(n) === 'first-layer'
			);
			return [
				[
					'policy-with-appearance',
					{
						at: AT,
						delivered: { notices: {}, objectionRoutes: [] },
						operations: ['ads'],
						policy: appearancePolicy,
						state: emptyState(),
					},
				],
				[
					'per-place-wording-de',
					{
						at: AT,
						delivered: {
							notices: deNotice ? { [deNotice.version]: AT } : {},
							objectionRoutes: [],
						},
						operations: ['stats'],
						policy: dePolicy,
						state: emptyState(),
					},
				],
				[
					'per-place-wording-us-ca',
					{
						at: AT,
						delivered: {
							notices: caNotice ? { [caNotice.version]: AT } : {},
							objectionRoutes: [],
						},
						operations: ['stats'],
						policy: caPolicy,
						state: emptyState(),
					},
				],
			] as [string, NativeGateInput][];
		})(),
	];
};

export const buildPolicyGateCases = function buildPolicyGateCases(): {
	engine: string;
	cases: NativeGateCase[];
} {
	const file = JSON.parse(readFileSync(VECTORS_PATH, 'utf8')) as VectorFile;
	const expanded = new Map<string, NativeGateInput>();
	const cases: NativeGateCase[] = [];
	for (const vector of file.cases) {
		const input = expandVector(vector.input);
		expanded.set(vector.name, input);
		const built = evaluate(vector.name, 'vector', input);
		const kinds = Object.fromEntries(
			Object.entries(built.expected.gates).map(([key, result]) => [
				key,
				{ open: result.open, reasons: result.reasons.map((r) => r.kind) },
			])
		);
		const expected = (vector.expected as { gates: unknown }).gates;
		if (JSON.stringify(kinds) !== JSON.stringify(expected)) {
			throw new Error(`${vector.name}: the expansion disagrees with gate.json`);
		}
		cases.push(built);
	}
	for (const [name, input] of supplementary(expanded)) {
		cases.push(evaluate(name, 'supplementary', input));
	}
	return { cases, engine: file.engine };
};

export const serializePolicyGateCases = (
	value: ReturnType<typeof buildPolicyGateCases>
): string => `${JSON.stringify(value, null, '\t')}\n`;

/** Whether this file is the process entry point, compared by realpath (see generate-protocol-fixtures.ts). */
const invokedAsProgram = function invokedAsProgram(): boolean {
	const [, entry] = process.argv;
	if (entry === undefined) {
		return false;
	}
	try {
		return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
	} catch {
		return false;
	}
};

if (invokedAsProgram()) {
	mkdirSync(dirname(CASES_PATH), { recursive: true });
	writeFileSync(CASES_PATH, serializePolicyGateCases(buildPolicyGateCases()));
}
