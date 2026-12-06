/**
 * Experiments on the contract-2 consent session.
 *
 * Keeps assignment and storage parity with contract 1 (`inth-experiment-v1`,
 * `c15t-experiment-v1` fallback and migration, `window.__inthExperiment` early
 * arm, same `control`-first weighted split) without importing contract 1's
 * dynamic assignment loader (so `session-kernel-boundary` stays static and
 * lazy-free).
 *
 * Arms on a policies session may vary `theme` (tokens, slots and
 * `consentActions` action styles) and prompt layout (`prompt.container`,
 * `prompt.edgeStyle`, `prompt.blockUntilChoice`), subject to the resolved
 * policy's settings. Any arm asking for action layout/ordering, primary actions,
 * preferences, opt-out links or copy is refused at init with an error naming
 * the experiment, arm and disallowed field.
 */

import type { FirstLayer } from '@inth/policies/envelope';
import type { Container, EdgeStyle } from '@inth/policies/types';
import {
	CONSENT_BANNER_EDGES,
	CONSENT_CARD_POSITIONS,
	CONSENT_DRAWER_SIDES,
} from '@inth/sdk-schema/types';
import type {
	BannerEdge,
	CardPosition,
	ConsentContainer,
	DrawerSide,
} from '@inth/sdk-schema/types';
import type {
	V3CommandBatchExperiment,
	V3ImpressionJourney,
	V3ImpressionRequest,
	V3ImpressionShown,
} from '@inth/sdk-schema/v3';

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
import { ConsentRequestError } from './consent-request-error';
import type { KeyValueStore } from './outbox';
import type { V2Transport } from './transport';

/** Matches `V3_EXPERIMENT_MAX_CHARS` in `@inth/sdk-schema/v3-wire`. */
const V3_EXPERIMENT_MAX_CHARS = 128;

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

const ALLOWED_ARM_KEYS: ReadonlySet<string> = new Set(['prompt', 'theme']);

const ALLOWED_PROMPT_KEYS: ReadonlySet<string> = new Set([
	'blockUntilChoice',
	'container',
	'edgeStyle',
]);

const ALLOWED_EDGE_STYLES: ReadonlySet<string> = new Set(['inset', 'flush']);

const CARD_POSITION_SET: ReadonlySet<string> = new Set(CONSENT_CARD_POSITIONS);
const BANNER_EDGE_SET: ReadonlySet<string> = new Set(CONSENT_BANNER_EDGES);
const DRAWER_SIDE_SET: ReadonlySet<string> = new Set(CONSENT_DRAWER_SIDES);

/** Normalized prompt layout overrides an experiment arm carries on a policies session. */
export interface ExperimentArmLayout {
	readonly container?: Container;
	readonly edgeStyle?: EdgeStyle;
	readonly blockUntilChoice?: boolean;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whether `value` contains a C0/DEL/C1 control character (including NUL) or an unpaired UTF-16 surrogate. */
const hasControlOrLoneSurrogate = (value: string): boolean => {
	for (let i = 0; i < value.length; i += 1) {
		const code = value.charCodeAt(i);
		if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
			return true;
		}
		if (code >= 0xd800 && code <= 0xdbff) {
			const next = value.charCodeAt(i + 1);
			if (next >= 0xdc00 && next <= 0xdfff) {
				i += 1;
			} else {
				return true;
			}
		} else if (code >= 0xdc00 && code <= 0xdfff) {
			return true;
		}
	}
	return false;
};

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

const validateArmContainer = function validateArmContainer(
	label: string,
	armName: string,
	container: unknown
): void {
	if (!isPlainObject(container)) {
		throw new Error(
			`${label} arm "${armName}": \`prompt.container\` must be a plain object.`
		);
	}
	const definedKeys = Object.entries(container)
		.filter(([, value]) => value !== undefined)
		.map(([key]) => key);
	const { type } = container;
	if (type === 'card') {
		const extra = definedKeys.filter((k) => k !== 'type' && k !== 'position');
		if (extra.length > 0) {
			const listed = extra.map((k) => `\`prompt.container.${k}\``).join(', ');
			throw new Error(
				`${label} arm "${armName}": unsupported field ${listed} on card container.`
			);
		}
		if (
			container.position !== undefined &&
			(typeof container.position !== 'string' ||
				!CARD_POSITION_SET.has(container.position))
		) {
			throw new Error(
				`${label} arm "${armName}": \`prompt.container.position\` must be one of ${CONSENT_CARD_POSITIONS.map((v) => `"${v}"`).join(', ')}.`
			);
		}
		return;
	}
	if (type === 'banner' || type === 'pill') {
		const extra = definedKeys.filter((k) => k !== 'type' && k !== 'edge');
		if (extra.length > 0) {
			const listed = extra.map((k) => `\`prompt.container.${k}\``).join(', ');
			throw new Error(
				`${label} arm "${armName}": unsupported field ${listed} on ${type} container.`
			);
		}
		if (
			container.edge !== undefined &&
			(typeof container.edge !== 'string' ||
				!BANNER_EDGE_SET.has(container.edge))
		) {
			throw new Error(
				`${label} arm "${armName}": \`prompt.container.edge\` must be one of ${CONSENT_BANNER_EDGES.map((v) => `"${v}"`).join(', ')}.`
			);
		}
		return;
	}
	if (type === 'drawer') {
		const extra = definedKeys.filter((k) => k !== 'type' && k !== 'side');
		if (extra.length > 0) {
			const listed = extra.map((k) => `\`prompt.container.${k}\``).join(', ');
			throw new Error(
				`${label} arm "${armName}": unsupported field ${listed} on drawer container.`
			);
		}
		if (
			container.side !== undefined &&
			(typeof container.side !== 'string' ||
				!DRAWER_SIDE_SET.has(container.side))
		) {
			throw new Error(
				`${label} arm "${armName}": \`prompt.container.side\` must be one of ${CONSENT_DRAWER_SIDES.map((v) => `"${v}"`).join(', ')}.`
			);
		}
		return;
	}
	throw new Error(
		`${label} arm "${armName}": \`prompt.container.type\` must be one of "card", "banner", "pill", "drawer".`
	);
};

const validateArmPrompt = function validateArmPrompt(
	label: string,
	armName: string,
	prompt: unknown
): void {
	if (!isPlainObject(prompt)) {
		throw new Error(
			`${label} arm "${armName}": \`prompt\` must be a plain object.`
		);
	}
	const badPromptKeys = Object.entries(prompt)
		.filter(([, value]) => value !== undefined)
		.map(([key]) => key)
		.filter((key) => !ALLOWED_PROMPT_KEYS.has(key));
	if (badPromptKeys.length > 0) {
		const listed = badPromptKeys.map((k) => `\`prompt.${k}\``).join(', ');
		throw new Error(
			`${label} arm "${armName}": unsupported field ${listed}. Policies-session experiment arms may vary \`prompt.container\`, \`prompt.edgeStyle\`, and \`prompt.blockUntilChoice\` only.`
		);
	}
	if (prompt.container !== undefined) {
		validateArmContainer(label, armName, prompt.container);
	}
	if (
		prompt.edgeStyle !== undefined &&
		(typeof prompt.edgeStyle !== 'string' ||
			!ALLOWED_EDGE_STYLES.has(prompt.edgeStyle))
	) {
		throw new Error(
			`${label} arm "${armName}": \`prompt.edgeStyle\` must be "inset" or "flush".`
		);
	}
	if (
		prompt.blockUntilChoice !== undefined &&
		typeof prompt.blockUntilChoice !== 'boolean'
	) {
		throw new Error(
			`${label} arm "${armName}": \`prompt.blockUntilChoice\` must be a boolean.`
		);
	}
};

const validateArmEntry = function validateArmEntry(
	label: string,
	armName: string,
	arm: unknown
): void {
	if (armName.length === 0 || armName.length > V3_EXPERIMENT_MAX_CHARS) {
		throw new Error(
			`${label}: arm name "${armName}" must be 1..${V3_EXPERIMENT_MAX_CHARS} characters.`
		);
	}
	if (hasControlOrLoneSurrogate(armName)) {
		throw new Error(
			`${label}: arm name "${armName}" must not contain control characters or unpaired surrogates.`
		);
	}
	if (!isPlainObject(arm)) {
		throw new Error(`${label} arm "${armName}": arm must be a plain object.`);
	}
	const disallowed = Object.entries(arm)
		.filter(([, value]) => value !== undefined)
		.map(([key]) => key)
		.filter((key) => !ALLOWED_ARM_KEYS.has(key));
	if (disallowed.length > 0) {
		const listed = disallowed.map((k) => `\`${k}\``).join(', ');
		throw new Error(
			`${label} arm "${armName}": unsupported field ${listed}. Policies-session experiment arms may vary \`theme\` and prompt layout (\`prompt.container\`, \`prompt.edgeStyle\`, \`prompt.blockUntilChoice\`) only.`
		);
	}
	if (arm.theme !== undefined) {
		validateArmTheme(label, armName, arm.theme);
	}
	if (arm.prompt !== undefined) {
		validateArmPrompt(label, armName, arm.prompt);
	}
};

/**
 * Validate an experiment for a policies session.
 *
 * Refuses malformed experiment config and any arm that tries to change
 * anything other than `theme` and prompt layout (`prompt.container`,
 * `prompt.edgeStyle`, `prompt.blockUntilChoice`), such as `prompt.layout`,
 * `prompt.primaryActions`, `preferences`, `optOutLink`, or copy.
 *
 * @throws {Error} Naming the experiment, offending arm and disallowed field(s).
 */
export const validateSessionExperiment = function validateSessionExperiment(
	experiment: ConsentExperiment
): void {
	if (typeof experiment.id !== 'string' || experiment.id.length === 0) {
		throw new Error(
			`inth experiment: \`id\` must be a non-empty string of 1..${V3_EXPERIMENT_MAX_CHARS} characters.`
		);
	}
	const label = `inth experiment "${experiment.id}"`;
	if (experiment.id.length > V3_EXPERIMENT_MAX_CHARS) {
		throw new Error(
			`${label}: \`id\` must be 1..${V3_EXPERIMENT_MAX_CHARS} characters.`
		);
	}
	if (hasControlOrLoneSurrogate(experiment.id)) {
		throw new Error(
			`${label}: \`id\` must not contain control characters or unpaired surrogates.`
		);
	}
	if (!isPlainObject(experiment.arms)) {
		throw new Error(`${label}: \`arms\` must be an object.`);
	}
	if (Object.hasOwn(experiment.arms, CONTROL_ARM)) {
		throw new Error(
			`${label}: \`control\` is your base theme; do not list it in \`arms\`.`
		);
	}
	if (experiment.arm !== undefined && !isArm(experiment, experiment.arm)) {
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
		validateArmEntry(label, armName, arm);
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

const normalizeExperimentContainer = function normalizeExperimentContainer(
	container: ConsentContainer
): Container {
	switch (container.type) {
		case 'card':
			return Object.freeze({
				position: (container.position ?? 'start') as CardPosition,
				type: 'card' as const,
			});
		case 'banner':
			return Object.freeze({
				edge: (container.edge ?? 'bottom') as BannerEdge,
				type: 'banner' as const,
			});
		case 'pill':
			return Object.freeze({
				edge: (container.edge ?? 'bottom') as BannerEdge,
				type: 'pill' as const,
			});
		default:
			return Object.freeze({
				side: (container.side ?? 'bottom') as DrawerSide,
				type: 'drawer' as const,
			});
	}
};

/** The assigned arm's prompt layout overrides, or `undefined` for `control` / unset / theme-only. */
export const experimentLayoutFor = function experimentLayoutFor(
	experiment: ConsentExperiment | undefined,
	assignment: Pick<ExperimentAssignment, 'id' | 'arm'> | null | undefined
): ExperimentArmLayout | undefined {
	if (!experiment || !assignment || assignment.id !== experiment.id) {
		return undefined;
	}
	if (
		assignment.arm === CONTROL_ARM ||
		!Object.hasOwn(experiment.arms, assignment.arm)
	) {
		return undefined;
	}
	const prompt = (
		experiment.arms as Record<
			string,
			{
				prompt?: {
					container?: ConsentContainer;
					edgeStyle?: EdgeStyle;
					blockUntilChoice?: boolean;
				};
			}
		>
	)[assignment.arm]?.prompt;
	if (!prompt) {
		return undefined;
	}
	const layout: {
		container?: Container;
		edgeStyle?: EdgeStyle;
		blockUntilChoice?: boolean;
	} = {};
	if (prompt.container !== undefined) {
		layout.container = normalizeExperimentContainer(prompt.container);
	}
	if (prompt.edgeStyle !== undefined) {
		layout.edgeStyle = prompt.edgeStyle;
	}
	if (prompt.blockUntilChoice !== undefined) {
		layout.blockUntilChoice = prompt.blockUntilChoice;
	}
	return layout.container !== undefined ||
		layout.edgeStyle !== undefined ||
		layout.blockUntilChoice !== undefined
		? Object.freeze(layout)
		: undefined;
};

/** Minimal resolved-policy fields checked when gating an experiment layout arm. */
export interface ExperimentLayoutPolicyCheck {
	readonly adapters?: readonly { readonly kind: string }[];
	readonly constraints?: readonly { readonly requirement: string }[];
	readonly settings?: {
		readonly pageBlocking?: 'forbidden' | 'allowed';
	};
}

/**
 * Returns a plain-language reason when `layout` conflicts with the visitor's
 * resolved policy settings, or `null` when the arm may run as configured.
 *
 * Enforces:
 * - `pageBlocking`: `blockUntilChoice: true` and `{ type: 'card', position: 'center' }`
 *   require `settings.pageBlocking === 'allowed'` and a choice prompt (never a notice
 *   or an exempt policy).
 * - IAB TCF `pill`: `{ type: 'pill' }` cannot carry IAB TCF disclosures.
 */
export const experimentLayoutConflict = function experimentLayoutConflict(
	layout: ExperimentArmLayout | undefined,
	policy: ExperimentLayoutPolicyCheck,
	firstLayer: FirstLayer
): string | null {
	if (!layout) {
		return null;
	}
	const isCenterCard =
		layout.container?.type === 'card' && layout.container.position === 'center';
	const wantsBlocking = layout.blockUntilChoice === true || isCenterCard;
	if (wantsBlocking) {
		if (policy.settings?.pageBlocking !== 'allowed') {
			return isCenterCard
				? 'a centered card blocks the page, which this policy does not allow'
				: 'blockUntilChoice blocks the page, which this policy does not allow';
		}
		const hasConsentChoice =
			policy.constraints === undefined
				? true
				: policy.constraints.some((c) => c.requirement === 'consent');
		if (
			firstLayer === 'notice' ||
			(firstLayer === 'none' && !hasConsentChoice)
		) {
			return 'page blocking applies only to a choice prompt';
		}
	}
	if (
		layout.container?.type === 'pill' &&
		policy.adapters?.some((a) => a.kind === 'iab-tcf') === true
	) {
		return 'a pill layout cannot carry IAB TCF disclosures';
	}
	return null;
};

/**
 * Overlay a duty-checked experiment arm layout onto a resolved policy's
 * presentation fields before building an envelope.
 */
export const applyExperimentLayoutToPolicy =
	function applyExperimentLayoutToPolicy<
		Policy extends {
			readonly block: boolean;
			readonly container: Container;
			readonly edgeStyle: EdgeStyle;
		},
	>(policy: Policy, layout: ExperimentArmLayout | undefined): Policy {
		if (!layout) {
			return policy;
		}
		const container = layout.container ?? policy.container;
		const edgeStyle = layout.edgeStyle ?? policy.edgeStyle;
		const block =
			container.type === 'card' && container.position === 'center'
				? true
				: (layout.blockUntilChoice ?? policy.block);
		return {
			...policy,
			block,
			container,
			edgeStyle,
		};
	};

/** Wire `{ id, arm }` reference attached to a command batch. */
export const commandBatchExperimentOf = (
	assignment: Pick<ExperimentAssignment, 'id' | 'arm'> | null | undefined
): V3CommandBatchExperiment | undefined =>
	assignment ? { arm: assignment.arm, id: assignment.id } : undefined;

const WARNED_IMPRESSION_STATUSES: ReadonlySet<number> = new Set([
	400, 404, 413,
]);

/**
 * Build the `POST /v1/consent/impressions` body for a first-layer impression
 * from the session's own state (matching the `subjectId`, `property`, `shown`
 * and `sdk` it sends on a command batch).
 */
export const buildSessionExperimentImpression =
	function buildSessionExperimentImpression(input: {
		assignment: Pick<ExperimentAssignment, 'id' | 'arm'>;
		journey?: V3ImpressionJourney;
		property: string | null;
		sdk?: string;
		shown: V3ImpressionShown;
		subjectId: string;
	}): V3ImpressionRequest {
		const request: V3ImpressionRequest = {
			experiment: {
				arm: input.assignment.arm,
				id: input.assignment.id,
			},
			property: input.property,
			shown: {
				age: input.shown.age,
				artifact: input.shown.artifact,
				language: input.shown.language,
				policy: input.shown.policy,
				territory: input.shown.territory,
			},
			subjectId: input.subjectId,
		};
		if (input.sdk) {
			request.sdk = input.sdk;
		}
		if (input.journey !== undefined) {
			request.journey = {
				id: input.journey.id,
				scope: input.journey.scope,
			};
		}
		return request;
	};

/**
 * Send a first-layer experiment impression detached (fire-and-forget).
 *
 * - `404`, `400`, `413`: dropped without retry; reported through `onWarn`.
 * - `422 stale-view` (and any other HTTP refusal): dropped without retry and
 *   without refetching the policy.
 * - Network failure: retried at most once (unless disposed), then dropped.
 */
export const sendSessionExperimentImpression =
	function sendSessionExperimentImpression(
		transport: V2Transport | null,
		impression: V3ImpressionRequest,
		options: {
			isDisposed?: () => boolean;
			onWarn?: (error: ConsentRequestError) => void;
		} = {}
	): void {
		const send = transport?.impressions;
		if (!send) {
			return;
		}
		const run = async (): Promise<void> => {
			for (let attempt = 0; attempt < 2; attempt += 1) {
				if (attempt > 0 && options.isDisposed?.()) {
					return;
				}
				try {
					// oxlint-disable-next-line no-await-in-loop -- One sequential retry on network failure only.
					await send(impression);
					return;
				} catch (error) {
					if (error instanceof ConsentRequestError) {
						if (WARNED_IMPRESSION_STATUSES.has(error.status)) {
							options.onWarn?.(error);
						}
						return;
					}
				}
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
	layout: ExperimentArmLayout | undefined;
	theme: ExperimentArmTheme | undefined;
} {
	if (experiment === undefined) {
		return { assignment: null, layout: undefined, theme: undefined };
	}
	validateSessionExperiment(experiment);
	const assignment = assignSessionExperiment(experiment, options);
	return {
		assignment,
		layout: experimentLayoutFor(experiment, assignment),
		theme: experimentThemeFor(experiment, assignment),
	};
};
