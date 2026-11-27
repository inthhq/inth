/**
 * Experiments on the contract-2 consent session.
 *
 * Keeps assignment and storage parity with contract 1 (`inth-experiment-v1`,
 * `c15t-experiment-v1` fallback and migration, `window.__inthExperiment` early
 * arm, same `control`-first weighted split) without importing contract 1's
 * dynamic assignment loader (so `session-kernel-boundary` stays static and
 * lazy-free).
 *
 * Arms on a policies session vary look only (`theme`: tokens, slots and
 * `consentActions` action styles). Any arm asking for layout, actions,
 * preferences, opt-out links or copy is refused at init with an error naming
 * the experiment, arm and disallowed field.
 */

import type { FirstLayer } from '@inth/policy-packs/envelope';
import type { V1ConsentSessionReport } from '@inth/sdk-schema/types';
import { V3_EXPERIMENT_MAX_CHARS } from '@inth/sdk-schema/v3';
import type { V3CommandBatchExperiment } from '@inth/sdk-schema/v3';

import type { StorageConfig } from '../libs/cookie';
import type {
	ConsentExperiment,
	ExperimentArmTheme,
	ExperimentAssignment,
} from '../libs/experiment';
import { CONTROL_ARM } from '../libs/experiment-presentation';
import {
	readEarlyExperimentArm,
	readStoredExperimentArm,
	writeStoredExperimentArm,
} from '../libs/experiment-storage';
import type { StoredExperimentArm } from '../libs/experiment-storage';
import {
	C15T_EXPERIMENT_STORAGE_KEY,
	EXPERIMENT_STORAGE_KEY,
} from '../libs/storage-keys';
import type { PolicyView } from './client-policy.model';
import type { KeyValueStore } from './outbox';
import type { V2Transport } from './transport';

const ALLOWED_THEME_KEYS: ReadonlySet<string> = new Set([
	'colors',
	'consentActions',
	'dark',
	'motion',
	'radius',
	'shadows',
	'slots',
	'spacing',
	'typography',
]);

const ALLOWED_ACTION_KEYS: ReadonlySet<string> = new Set([
	'accept',
	'customize',
	'default',
	'dismiss',
	'primary',
	'reject',
]);

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const armNamesOf = (experiment: ConsentExperiment): string[] => [
	CONTROL_ARM,
	...Object.keys(experiment.arms).filter((name) => name !== CONTROL_ARM),
];

const isArm = (experiment: ConsentExperiment, name: string): boolean =>
	name === CONTROL_ARM || Object.hasOwn(experiment.arms, name);

const validateArmTheme = function validateArmTheme(
	label: string,
	armName: string,
	theme: unknown
): void {
	if (!isPlainObject(theme)) {
		throw new Error(
			`${label} arm "${armName}": \`theme\` must be a plain object.`
		);
	}
	const badThemeKeys = Object.entries(theme)
		.filter(([, value]) => value !== undefined)
		.map(([key]) => key)
		.filter((key) => !ALLOWED_THEME_KEYS.has(key));
	if (badThemeKeys.length > 0) {
		const listed = badThemeKeys.map((k) => `\`theme.${k}\``).join(', ');
		throw new Error(
			`${label} arm "${armName}": unsupported field ${listed}. Policies-session experiment arms may vary theme tokens and action styles only.`
		);
	}
	if (theme.consentActions !== undefined) {
		if (!isPlainObject(theme.consentActions)) {
			throw new Error(
				`${label} arm "${armName}": \`theme.consentActions\` must be a plain object.`
			);
		}
		const badActions = Object.entries(theme.consentActions)
			.filter(([, value]) => value !== undefined)
			.map(([key]) => key)
			.filter((key) => !ALLOWED_ACTION_KEYS.has(key));
		if (badActions.length > 0) {
			const listed = badActions
				.map((k) => `\`theme.consentActions.${k}\``)
				.join(', ');
			throw new Error(
				`${label} arm "${armName}": unsupported action style ${listed}.`
			);
		}
	}
};

/**
 * Validate an experiment for a policies session.
 *
 * Refuses malformed experiment config and any arm that tries to change
 * anything other than `theme` (such as `prompt`, `preferences`, `optOutLink`
 * or copy).
 *
 * @throws {Error} Naming the experiment, offending arm and disallowed field(s).
 */
export const validateSessionExperiment = function validateSessionExperiment(
	experiment: ConsentExperiment
): void {
	if (
		typeof experiment.id !== 'string' ||
		experiment.id.length === 0 ||
		experiment.id.length > V3_EXPERIMENT_MAX_CHARS
	) {
		throw new Error(
			`inth experiment: \`id\` must be a non-empty string of at most ${V3_EXPERIMENT_MAX_CHARS} characters.`
		);
	}
	const label = `inth experiment "${experiment.id}"`;
	if (!isPlainObject(experiment.arms)) {
		throw new Error(`${label}: \`arms\` must be an object.`);
	}
	if (Object.hasOwn(experiment.arms, CONTROL_ARM)) {
		throw new Error(
			`${label}: \`control\` is your base theme; do not list it in \`arms\`.`
		);
	}
	if (
		experiment.arm !== undefined &&
		!isArm(experiment, experiment.arm)
	) {
		throw new Error(
			`${label}: arm "${experiment.arm}" is not \`control\` or one of \`arms\`.`
		);
	}
	if (experiment.arm === undefined && experiment.split) {
		const unknown = Object.keys(experiment.split).filter(
			(name) => !isArm(experiment, name)
		);
		if (unknown.length > 0) {
			throw new Error(
				`${label}: split names ${unknown.map((name) => `"${name}"`).join(', ')}, which ${unknown.length === 1 ? 'is not an arm' : 'are not arms'}.`
			);
		}
		const total = Object.values(experiment.split).reduce<number>(
			(sum, weight) => sum + Math.max(0, weight ?? 0),
			0
		);
		if (!(total > 0) || !Number.isFinite(total)) {
			throw new Error(
				`${label}: split must give at least one arm a finite positive weight.`
			);
		}
	}
	for (const [armName, arm] of Object.entries(experiment.arms)) {
		if (armName.length === 0 || armName.length > V3_EXPERIMENT_MAX_CHARS) {
			throw new Error(
				`${label}: arm name "${armName}" must be 1..${V3_EXPERIMENT_MAX_CHARS} characters.`
			);
		}
		if (!isPlainObject(arm)) {
			throw new Error(`${label} arm "${armName}": arm must be a plain object.`);
		}
		const disallowed = Object.entries(arm)
			.filter(([, value]) => value !== undefined)
			.map(([key]) => key)
			.filter((key) => key !== 'theme');
		if (disallowed.length > 0) {
			const listed = disallowed.map((k) => `\`${k}\``).join(', ');
			throw new Error(
				`${label} arm "${armName}": unsupported field ${listed}. Policies-session experiment arms may vary \`theme\` (theme tokens and action styles) only.`
			);
		}
		if (arm.theme !== undefined) {
			validateArmTheme(label, armName, arm.theme);
		}
	}
};

/**
 * Server-safe synchronous seed: uses a server-prefetched assignment or host
 * `experiment.arm` when present; returns `null` when browser assignment via
 * `split` must wait for the client.
 */
export const seedSessionExperiment = function seedSessionExperiment(
	experiment: ConsentExperiment,
	prefetched?: ExperimentAssignment | null
): ExperimentAssignment | null {
	const acknowledgedDiagnostics = experiment.acknowledgeDiagnostics === true;
	if (prefetched?.id === experiment.id && isArm(experiment, prefetched.arm)) {
		return Object.freeze({ ...prefetched, acknowledgedDiagnostics });
	}
	if (experiment.arm !== undefined) {
		return Object.freeze({
			acknowledgedDiagnostics,
			arm: experiment.arm,
			assignedBy: 'host',
			id: experiment.id,
		});
	}
	return null;
};

const parseStoredArm = function parseStoredArm(
	raw: string | null | undefined
): StoredExperimentArm | null {
	if (!raw) {
		return null;
	}
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!isPlainObject(parsed)) {
			return null;
		}
		return typeof parsed.id === 'string' && typeof parsed.arm === 'string'
			? { arm: parsed.arm, id: parsed.id }
			: null;
	} catch {
		return null;
	}
};

const readFromStore = function readFromStore(
	store: KeyValueStore
): StoredExperimentArm | null {
	try {
		const stored = parseStoredArm(store.getItem(EXPERIMENT_STORAGE_KEY));
		if (stored) {
			return stored;
		}
		const c15t = parseStoredArm(store.getItem(C15T_EXPERIMENT_STORAGE_KEY));
		if (c15t) {
			try {
				store.setItem(
					EXPERIMENT_STORAGE_KEY,
					JSON.stringify({ arm: c15t.arm, id: c15t.id })
				);
			} catch {
				// Best effort copy.
			}
		}
		return c15t;
	} catch {
		return null;
	}
};

const knownArmFor = function knownArmFor(
	experiment: ConsentExperiment,
	options: {
		storage?: KeyValueStore | null;
		storageConfig?: StorageConfig;
	}
): StoredExperimentArm | null {
	const early = readEarlyExperimentArm();
	if (early?.id === experiment.id && isArm(experiment, early.arm)) {
		return early;
	}
	if (options.storage === null) {
		return null;
	}
	if (options.storage !== undefined) {
		return readFromStore(options.storage);
	}
	return readStoredExperimentArm(options.storageConfig);
};

/**
 * Assign an arm identically to contract 1's `pickExperimentArm`:
 * prefetched/host arm wins; otherwise early arm (`window.__inthExperiment`),
 * stored arm (`inth-experiment-v1` / `c15t-experiment-v1`), or weighted pick
 * over `['control', ...Object.keys(arms)]`.
 */
export const assignSessionExperiment = function assignSessionExperiment(
	experiment: ConsentExperiment,
	options: {
		initialExperiment?: ExperimentAssignment | null;
		storage?: KeyValueStore | null;
		storageConfig?: StorageConfig;
		random?: () => number;
	} = {}
): ExperimentAssignment {
	const seeded = seedSessionExperiment(experiment, options.initialExperiment);
	if (seeded !== null) {
		return seeded;
	}
	const stored = knownArmFor(experiment, options);
	const acknowledgedDiagnostics = experiment.acknowledgeDiagnostics === true;
	const make = (arm: string): ExperimentAssignment =>
		Object.freeze({
			acknowledgedDiagnostics,
			arm,
			assignedBy: 'inth',
			id: experiment.id,
		});
	if (stored?.id === experiment.id && isArm(experiment, stored.arm)) {
		return make(stored.arm);
	}
	const names = armNamesOf(experiment);
	const split = experiment.split as
		| Record<string, number | undefined>
		| undefined;
	const weights = names.map((name) =>
		split ? Math.max(0, (Object.hasOwn(split, name) ? split[name] : 0) ?? 0) : 1
	);
	const total = weights.reduce((sum, weight) => sum + weight, 0);
	let point = (options.random ?? Math.random)() * total;
	for (const [index, name] of names.entries()) {
		point -= weights[index] ?? 0;
		if (point < 0) {
			return make(name);
		}
	}
	return make(names.at(-1) ?? CONTROL_ARM);
};

/**
 * Persist an Inth-assigned arm once the first layer is shown, matching
 * contract 1 (`inth-experiment-v1`, cookie fallback when using browser storage).
 * Host-assigned arms are not persisted. Never throws.
 */
export const persistSessionExperimentArm = function persistSessionExperimentArm(
	assignment: ExperimentAssignment,
	options: {
		storage?: KeyValueStore | null;
		storageConfig?: StorageConfig;
	} = {}
): void {
	if (assignment.assignedBy !== 'inth' || options.storage === null) {
		return;
	}
	const record: StoredExperimentArm = {
		arm: assignment.arm,
		id: assignment.id,
	};
	if (options.storage !== undefined) {
		try {
			options.storage.setItem(EXPERIMENT_STORAGE_KEY, JSON.stringify(record));
		} catch {
			// Best effort.
		}
		return;
	}
	writeStoredExperimentArm(record, options.storageConfig);
};

/** The assigned arm's theme overrides, or `undefined` for `control` / unset. */
export const experimentThemeFor = function experimentThemeFor(
	experiment: ConsentExperiment | undefined,
	assignment: Pick<ExperimentAssignment, 'id' | 'arm'> | null | undefined
): ExperimentArmTheme | undefined {
	if (!experiment || !assignment || assignment.id !== experiment.id) {
		return undefined;
	}
	if (
		assignment.arm === CONTROL_ARM ||
		!Object.hasOwn(experiment.arms, assignment.arm)
	) {
		return undefined;
	}
	return (experiment.arms as Record<string, { theme?: ExperimentArmTheme }>)[
		assignment.arm
	]?.theme;
};

/** Wire `{ id, arm }` reference attached to a command batch. */
export const commandBatchExperimentOf = (
	assignment: Pick<ExperimentAssignment, 'id' | 'arm'> | null | undefined
): V3CommandBatchExperiment | undefined =>
	assignment ? { arm: assignment.arm, id: assignment.id } : undefined;

const splitTerritory = function splitTerritory(
	territory: string | null
): { country: string | null; region: string | null } {
	if (!territory) {
		return { country: null, region: null };
	}
	const dash = territory.indexOf('-');
	if (dash > 0) {
		return {
			country: territory.slice(0, dash),
			region: territory.slice(dash + 1) || null,
		};
	}
	return { country: territory, region: null };
};

/**
 * Build the `POST /v1/consent/sessions` report body for a first-layer
 * impression of a contract-2 session running an experiment.
 */
export const buildSessionExperimentReport =
	function buildSessionExperimentReport(input: {
		adapter?: string;
		assignment: Pick<ExperimentAssignment, 'id' | 'arm'>;
		firstLayer: FirstLayer;
		gpc: boolean;
		view: PolicyView;
	}): V1ConsentSessionReport {
		const { country, region } = splitTerritory(
			input.view.resolution.place.territory
		);
		const coverage = input.view.policy.coverage.status;
		let matchedBy: 'region' | 'country' | 'default' | 'fallback';
		if (coverage === 'fallback' || coverage === 'unknown') {
			matchedBy = 'fallback';
		} else if (region === null) {
			matchedBy = country === null ? 'default' : 'country';
		} else {
			matchedBy = 'region';
		}
		let model: 'opt-in' | 'opt-out' | 'none';
		if (input.firstLayer === 'choice') {
			model = 'opt-in';
		} else if (input.view.policy.rights.length > 0) {
			model = 'opt-out';
		} else {
			model = 'none';
		}
		const report: V1ConsentSessionReport = {
			country,
			experiment: {
				arm: input.assignment.arm,
				id: input.assignment.id,
			},
			gpc: input.gpc,
			language: input.view.wording.language,
			policy: {
				fingerprint: input.view.hashes.policy,
				id: input.view.hashes.policy,
				matchedBy,
				model,
			},
			region,
			resolution: 'matched',
			revision: input.view.hashes.artifact,
			source: 'init',
		};
		if (input.adapter) {
			report.adapter = input.adapter;
		}
		return report;
	};

/**
 * Send a session report detached (fire-and-forget). Never blocks or delays
 * saves, and drops any failure silently without surfacing to the visitor.
 */
export const sendSessionExperimentReport = function sendSessionExperimentReport(
	transport: V2Transport | null,
	report: V1ConsentSessionReport
): void {
	const send = transport?.reportSession;
	if (!send) {
		return;
	}
	const run = async (): Promise<void> => {
		try {
			await send(report);
		} catch {
			// Best effort: never surface a failed report to the visitor.
		}
	};
	void run();
};

/** Resolve and validate a session's experiment options in one step. */
export const initSessionExperiment = function initSessionExperiment(
	experiment: ConsentExperiment | undefined,
	options: {
		initialExperiment?: ExperimentAssignment | null;
		random?: () => number;
		storage?: KeyValueStore | null;
		storageConfig?: StorageConfig;
	}
): {
	assignment: Readonly<ExperimentAssignment> | null;
	theme: ExperimentArmTheme | undefined;
} {
	if (experiment === undefined) {
		return { assignment: null, theme: undefined };
	}
	validateSessionExperiment(experiment);
	const assignment = assignSessionExperiment(experiment, options);
	return {
		assignment,
		theme: experimentThemeFor(experiment, assignment),
	};
};
