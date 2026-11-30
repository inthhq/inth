/**
 * What a brand-new visitor meets in each place, computed by the engine
 * alone: resolve the policy, then run the engine's own first-layer and gate
 * functions on an empty state (plus a GPC signal when the visitor sends
 * one). The first layer is what the visitor sees before anything is
 * delivered; the tools' states are read once the page shows that layer
 * and its persistent links, before any choice. No SDK, no backend, no
 * browser storage, so every place can be compared on one page at once.
 * The live preview runs the same policy
 * through the real SDK; where the two disagree, the SDK is the one to
 * check (see the README's known gaps).
 */
import type { Artifact } from '@inth/policy-packs/artifact';
import { firstLayer } from '@inth/policy-packs/envelope';
import type { FirstLayer } from '@inth/policy-packs/envelope';
import {
	artifactDeliveries,
	gate,
	settingsLinkShown,
} from '@inth/policy-packs/gate';
import type { GateInput, GateReason } from '@inth/policy-packs/gate';
import { initialState, observeSignals } from '@inth/policy-packs/state';
import type {
	Constraint,
	Requirement,
	ResolvedPolicy,
} from '@inth/policy-packs/types';
import type { V3AgeInput } from '@inth/sdk-schema/v3';

import { serviceInfo } from './catalogue';
import { resolveFor } from './project';
import type { ProjectConfig } from './project';

/** Strictest first: the requirement a tool's row shows. */
const ORDER: readonly Requirement[] = [
	'prohibited',
	'consent',
	'opt-out',
	'objectable',
	'notice',
	'exempt',
];

/** The strictest requirement among one operation's constraints. */
export const strictest = (
	constraints: readonly Constraint[]
): Requirement | 'none' =>
	ORDER.find((r) => constraints.some((c) => c.requirement === r)) ?? 'none';

const ACTIVITY_WORDS: Record<string, string> = {
	profiling: 'profiling',
	sale: 'sale',
	share: 'sharing',
	'targeted-ads': 'targeted ads',
};

/** What a GPC signal does here, from the pack's own duty, in plain words. */
export const gpcWords = function gpcWords(policy: ResolvedPolicy): string {
	const activities = [
		...new Set(
			(policy.duties.gpc ?? [])
				.filter((g) => g.handling !== 'ignored')
				.map((g) => g.activity)
		),
	];
	if (activities.length === 0) {
		return 'No rule here makes a site act on it.';
	}
	const words = activities.map((a) => ACTIVITY_WORDS[a] ?? a).join(' and ');
	return policy.signals.length > 0
		? `Honoured as an opt-out of ${words}.`
		: `Honoured as an opt-out of ${words}; none of these tools is one.`;
};

export interface ToolOutcome {
	key: string;
	label: string;
	requirement: Requirement | 'none';
	open: boolean;
	reasons: readonly GateReason[];
}

export interface PlaceOutcome {
	territory: string;
	packs: readonly string[];
	firstLayer: FirstLayer;
	/** Persistent links the policy asks for, by their visible titles. */
	links: readonly string[];
	/** What GPC does here, in plain words. */
	gpc: string;
	tools: readonly ToolOutcome[];
}

/** The policy's state for a new visitor, with GPC recorded when it is sent. */
const newVisitorState = function newVisitorState(
	policy: ResolvedPolicy,
	gpc: boolean,
	_at: string
) {
	// The same call the backend makes when a batch carries GPC.
	return observeSignals(initialState(), { gpc }, policy).state;
};

export const linksOf = (policy: ResolvedPolicy): string[] => [
	...policy.rights.map((r) => r.titles.en ?? r.id),
	...(policy.duties.noticeAtCollection ? ['Notice at Collection'] : []),
	...(policy.notices.some(
		(n) => n.id === '@settings-link' && settingsLinkShown(policy, n)
	)
		? ['Privacy settings']
		: []),
];

/**
 * The reason to show for a closed gate: a ban first (consent cannot lift
 * it), then GPC, then a missing choice, else the engine's first reason.
 */
export const primaryReason = function primaryReason<R extends { kind: string }>(
	requirement: Requirement | 'none',
	reasons: readonly R[]
): R | undefined {
	const find = (kind: GateReason['kind']) =>
		reasons.find((r) => r.kind === kind);
	if (requirement === 'prohibited') {
		return find('prohibited') ?? reasons[0];
	}
	return find('signal-active') ?? find('no-grant') ?? reasons[0];
};

export const toolLabel = function toolLabel(key: string): string {
	const [service, operation] = key.split('/');
	const info = serviceInfo(service ?? '');
	const op = info?.operations.find((o) => o.id === operation);
	return op ? `${info?.label}: ${op.label}` : (info?.label ?? key);
};

export const placeOutcome = function placeOutcome(
	artifact: Artifact,
	config: ProjectConfig,
	territory: string,
	age: V3AgeInput,
	gpc: boolean,
	at: string
): PlaceOutcome {
	const { policy, packs } = resolveFor(artifact, config, territory, age, at);
	const state = newVisitorState(policy, gpc, at);
	const layer = firstLayer({
		at,
		delivered: { notices: {}, objectionRoutes: [] },
		policy,
		state,
	});
	const site = policy.operations.filter((o) => !o.synthetic);
	// Once the page has shown its first layer and links: persistent links
	// deliver their notices (the engine's own rule), a banner delivers the
	// notices it carries, and a first-layer objection switch delivers its
	// route. The visitor has chosen nothing yet.
	const shown = layer !== 'none';
	const notices: Record<string, string> = artifactDeliveries(policy, at);
	if (shown) {
		for (const notice of policy.notices) {
			if (notice.placement === 'first-layer') {
				notices[notice.version] = at;
			}
		}
	}
	const input: GateInput = {
		at,
		delivered: {
			notices,
			objectionRoutes:
				shown && policy.duties.objectionPlacement === 'first-layer'
					? site.map((o) => o.key)
					: [],
		},
		policy,
		state,
	};
	const tools = policy.operations
		.filter((o) => !o.synthetic)
		.map((o): ToolOutcome => {
			const result = gate(o.key, input);
			return {
				key: o.key,
				label: toolLabel(o.key),
				open: result.open,
				reasons: result.reasons,
				requirement: strictest(
					policy.constraints.filter((c) => c.operation === o.key)
				),
			};
		});
	return {
		firstLayer: layer,
		gpc: gpcWords(policy),
		links: linksOf(policy),
		packs: packs.filter((id) => id !== 'fallback' && id !== 'unknown'),
		territory,
		tools,
	};
};
