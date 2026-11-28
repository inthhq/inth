/**
 * Server-to-browser first-paint handoff for the policies session.
 *
 * `provideInthServer()` resolves first paint via `resolveFirstPaint()` and
 * serializes {@link SessionFirstPaintBoot} through Angular `TransferState`.
 * Before the browser session finishes starting, `ConsentManager` and
 * `ConsentSession` render directly from this boot so the server HTML and
 * initial browser hydration match with zero banner flash.
 *
 * @packageDocumentation
 * @internal
 */

import type {
	AllConsentNames,
	ConsentSnapshot,
	ConsentState,
	HasCondition,
	HasTarget,
	KernelOverrides,
} from '@inth/sdk/engine';
import type { FirstPaint, V2View } from '@inth/sdk/session';
import { firstPaintPayload, toClientPolicy } from '@inth/sdk/session';
import { pendingBootSnapshot } from '@inth/sdk/surface-state';
import type {
	ControllerSession,
	SurfacePressResult,
} from '@inth/sdk/ui/utils/envelope-controller';
import type {
	SurfaceEnvelope,
	SurfaceLabel,
} from '@inth/sdk/ui/utils/envelope-surface';

type FirstPaintPayload = ReturnType<typeof firstPaintPayload>;

/** JSON-serializable policies first paint carried in Angular `TransferState`. */
export interface SessionFirstPaintBoot {
	readonly contract: 2;
	readonly init: V2View;
	readonly envelope: SurfaceEnvelope;
	readonly firstLayer: FirstPaint['firstLayer'];
	readonly open: readonly string[];
	readonly operations: readonly string[];
	readonly cookie: {
		readonly name: string;
		readonly value: string | null;
	};
	readonly gpc: boolean;
	readonly instantOutcomes: {
		readonly 'accept-all': readonly string[];
		readonly 'reject-all': readonly string[];
	};
	readonly nextChangeAt: string | null;
	readonly experiment?: {
		readonly id: string;
		readonly arm: string;
	};
	/** Request clock (omitted for shared/prerendered renders). */
	readonly now?: number;
}

/** Converts a server {@link FirstPaint} into the serializable boot payload. */
export const toFirstPaintBoot = function toFirstPaintBoot(
	paint: FirstPaint,
	options: { now?: number } = {}
): SessionFirstPaintBoot {
	const payload = firstPaintPayload(paint);
	const boot: {
		-readonly [Key in keyof SessionFirstPaintBoot]: SessionFirstPaintBoot[Key];
	} = {
		contract: 2,
		cookie: payload.cookie,
		envelope: paint.envelope as unknown as SurfaceEnvelope,
		firstLayer: payload.firstLayer,
		gpc: payload.gpc,
		init: paint.init,
		instantOutcomes: payload.instantOutcomes,
		nextChangeAt: payload.nextChangeAt,
		open: payload.open,
		operations: payload.operations,
	};
	if (payload.experiment) {
		boot.experiment = payload.experiment;
	}
	if (options.now !== undefined) {
		boot.now = options.now;
	}
	return boot;
};

/** Reconstructs the {@link FirstPaintPayload} consumed by `serverScriptStart`. */
export const bootToFirstPaintPayload = function bootToFirstPaintPayload(
	boot: SessionFirstPaintBoot
): FirstPaintPayload {
	const payload: {
		-readonly [Key in keyof FirstPaintPayload]: FirstPaintPayload[Key];
	} = {
		contract: 2,
		cookie: boot.cookie,
		firstLayer: boot.firstLayer,
		gpc: boot.gpc,
		instantOutcomes: {
			'accept-all': [...boot.instantOutcomes['accept-all']],
			'reject-all': [...boot.instantOutcomes['reject-all']],
		},
		nextChangeAt: boot.nextChangeAt,
		open: [...boot.open],
		operations: [...boot.operations],
	};
	if (boot.experiment) {
		payload.experiment = boot.experiment;
	}
	return payload;
};

const PURPOSES = [
	'necessary',
	'functionality',
	'experience',
	'measurement',
	'marketing',
] as const satisfies readonly AllConsentNames[];

/** Evaluates `has(target)` against a first-paint boot's open gate set. */
export const hasInFirstPaint = function hasInFirstPaint(
	boot: SessionFirstPaintBoot,
	target: HasTarget | HasCondition<AllConsentNames>
): boolean {
	const open = new Set(boot.open);
	const evalTarget = (
		node: HasTarget | HasCondition<AllConsentNames>
	): boolean => {
		if (typeof node === 'string') {
			return open.has(`purpose:${node}`);
		}
		if (!node || typeof node !== 'object') {
			return false;
		}
		if ('service' in node) {
			if ('operation' in node && typeof node.operation === 'string') {
				return open.has(`${node.service}/${node.operation}`);
			}
			const prefix = `${node.service}/`;
			const matching = boot.operations.filter(
				(op) => op === node.service || op.startsWith(prefix)
			);
			return matching.length > 0 && matching.every((op) => open.has(op));
		}
		if ('and' in node && Array.isArray(node.and)) {
			return node.and.every(evalTarget);
		}
		if ('or' in node && Array.isArray(node.or)) {
			return node.or.some(evalTarget);
		}
		if ('not' in node) {
			return !evalTarget(node.not);
		}
		return false;
	};
	return evalTarget(target);
};

/** Builds the `ConsentSnapshot` shape from a server first-paint boot. */
export const firstPaintToSnapshot = function firstPaintToSnapshot(
	boot: SessionFirstPaintBoot,
	options: {
		consentCategories?: AllConsentNames[];
		overrides?: KernelOverrides;
	} = {}
): ConsentSnapshot {
	const base = pendingBootSnapshot({
		consentCategories: options.consentCategories,
		gpc: boot.gpc,
		overrides: options.overrides,
	});
	const openSet = new Set(boot.open);
	const gates = new Map(
		boot.operations.map((op) => [
			op,
			{
				nextChangeAt: openSet.has(op) ? boot.nextChangeAt : null,
				open: openSet.has(op),
				reasons: [] as readonly never[],
			},
		])
	);
	const effectivePermissions = Object.fromEntries(
		PURPOSES.map((purpose) => [
			purpose,
			gates.get(`purpose:${purpose}`)?.open === true,
		])
	) as ConsentState;
	const policy = toClientPolicy(boot.init);
	return Object.freeze({
		...base,
		activeUI: boot.firstLayer === 'none' ? 'none' : 'banner',
		contract: 2 as const,
		effectivePermissions: Object.freeze(effectivePermissions),
		evaluatedAt: boot.now ?? 0,
		experiment: boot.experiment
			? { arm: boot.experiment.arm, id: boot.experiment.id }
			: null,
		firstLayer: boot.firstLayer,
		gates,
		model: 'policy-packs' as const,
		nextDeadline:
			boot.nextChangeAt === null ? null : Date.parse(boot.nextChangeAt),
		policy,
		policyPending: false,
		promptRequirement:
			boot.firstLayer === 'none'
				? { kind: 'none' as const }
				: { kind: boot.firstLayer, reason: 'missing' as const },
		registration: boot.init.resolution.registration,
		scriptRegistry:
			(boot.init.scriptRegistry as ConsentSnapshot['scriptRegistry']) ?? null,
		session: Object.freeze({
			contract: 2 as const,
			firstLayer: boot.firstLayer,
			held: false,
			pending: 0,
			policy: boot.init.policy.hash,
			revision: 'root',
			status: 'ready' as const,
		}),
		signals: Object.freeze({ gpc: boot.gpc }),
		wording: boot.init.wording,
	} as unknown as ConsentSnapshot);
};

const refused = (): Promise<SurfacePressResult> =>
	Promise.resolve({ ok: false, reason: 'first-paint' });

const noop = () => undefined;

/**
 * Inert `ControllerSession` backed by a server first-paint boot (or empty
 * pending state when `boot` is `null`), so `ConsentSession` renders the exact
 * envelope on the server and during hydration before the live session starts.
 */
export const createFirstPaintSession = function createFirstPaintSession(
	boot: SessionFirstPaintBoot | null
): ControllerSession & { has: (target: unknown) => boolean } {
	if (!boot) {
		return {
			acknowledge: refused,
			cancel: noop,
			capture: () => null,
			confirm: refused,
			dismiss: refused,
			envelope: null,
			has: (target) => target === 'necessary',
			markDelivered: noop,
			pendingLifts: [],
			press: refused,
			save: refused,
			slotText: () => null,
			subscribe: () => noop,
			view: null,
		};
	}

	const slots = new Map<string, SurfaceLabel>(
		boot.init.wording.slots.map(([id, text, locked, lang]) => [
			id,
			{ lang, locked, text },
		])
	);
	const view: NonNullable<ControllerSession['view']> = {
		legalLinks: boot.init.envelopeInputs.legalLinks,
		policy: {
			appearance: boot.init.policy.presentation.appearance,
			duties: boot.init.policy.duties as NonNullable<
				ControllerSession['view']
			>['policy']['duties'],
			hash: boot.init.policy.hash,
			notices: boot.init.policy.notices,
			rights: boot.init.policy.rights,
		},
		services: boot.init.envelopeInputs.services,
		wording: boot.init.wording,
	};

	const envelope: SurfaceEnvelope =
		boot.envelope.firstLayer === boot.firstLayer
			? boot.envelope
			: { ...boot.envelope, firstLayer: boot.firstLayer };

	return {
		acknowledge: refused,
		cancel: noop,
		capture: () => null,
		confirm: refused,
		dismiss: refused,
		envelope,
		has: (target) =>
			hasInFirstPaint(
				boot,
				target as HasTarget | HasCondition<AllConsentNames>
			),
		markDelivered: noop,
		pendingLifts: [],
		press: refused,
		save: refused,
		slotText: (slot) => slots.get(slot) ?? null,
		subscribe: () => noop,
		view,
	};
};
