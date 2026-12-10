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
import type { FirstPaint, ServerInit, V2View } from '@inth/sdk/session';
import {
	firstPaintGateView,
	firstPaintPayload,
	firstPaintViewHas,
	toClientPolicy,
} from '@inth/sdk/session';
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
	/**
	 * Keys only an unsigned cookie claims open. They open no gate; they say
	 * the browser engine will run what they allow at once.
	 */
	readonly claimedOpen?: readonly string[];
	readonly operations: readonly string[];
	readonly cookie: {
		readonly name: string;
		readonly value: string | null;
	};
	readonly choicePurposes?: readonly AllConsentNames[];
	readonly gpc: boolean;
	readonly instantOutcomes: {
		readonly 'accept-all': readonly string[];
		readonly 'reject-all': readonly string[];
	};
	readonly nextChangeAt: string | null;
	readonly experiment?: {
		readonly id: string;
		readonly arm: string;
	} | null;
	/** Request clock (omitted for shared/prerendered renders). */
	readonly now?: number;
	/**
	 * The `/init` query the render asked, for this visitor's request only
	 * (omitted for shared/prerendered renders). With it, the browser session
	 * answers its first matching `/init` from `init`, with no request.
	 */
	readonly query?: ServerInit['query'];
}

/** Converts a server {@link FirstPaint} into the serializable boot payload. */
export const toFirstPaintBoot = function toFirstPaintBoot(
	paint: FirstPaint,
	options: { now?: number; shared?: boolean } = {}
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
	if (payload.choicePurposes !== undefined) {
		boot.choicePurposes = payload.choicePurposes;
	}
	if (payload.claimedOpen !== undefined) {
		boot.claimedOpen = payload.claimedOpen;
	}
	if (payload.experiment !== undefined) {
		boot.experiment = payload.experiment;
	}
	if (options.now !== undefined) {
		boot.now = options.now;
	}
	if (paint.initQuery && !options.shared) {
		boot.query = paint.initQuery;
	}
	return boot;
};

/**
 * The render's `/init` answer and query, for the browser session's first
 * `/init`, when the boot carries the query.
 *
 * @internal
 */
export const bootServerInit = function bootServerInit(
	boot: SessionFirstPaintBoot | null | undefined
): ServerInit | undefined {
	return boot?.query
		? { query: boot.query, view: boot.init as unknown as ServerInit['view'] }
		: undefined;
};

/** What the browser session takes from the server render. @internal */
export interface ServerHandoff {
	/** The render's `/init` answer, for the session's first `/init`. */
	readonly serverInit?: ServerInit;
	/** The render's envelope, whose hash the session reuses for the same envelope. */
	readonly serverEnvelope?: unknown;
}

/**
 * The boot's `/init` answer ({@link bootServerInit}) and envelope, for the
 * browser session.
 *
 * @internal
 */
export const bootServerHandoff = function bootServerHandoff(
	boot: SessionFirstPaintBoot | null | undefined
): ServerHandoff {
	return { serverEnvelope: boot?.envelope, serverInit: bootServerInit(boot) };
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
		registration: boot.init.resolution.registration,
	};
	if (boot.choicePurposes !== undefined) {
		payload.choicePurposes = [...boot.choicePurposes];
	}
	if (boot.claimedOpen !== undefined) {
		payload.claimedOpen = [...boot.claimedOpen];
	}
	if (boot.init.scriptRegistry !== undefined) {
		payload.scriptRegistry = boot.init.scriptRegistry;
	}
	if (boot.experiment !== undefined) {
		payload.experiment = boot.experiment;
	}
	if (boot.init.branding !== undefined) {
		payload.branding = boot.init.branding;
	}
	if (boot.init.policy.adapters?.length) {
		payload.surface = {
			envelope: {},
			view: {
				legalLinks: {},
				policy: {
					adapters: boot.init.policy.adapters.map((adapter) => ({
						kind: adapter.kind,
						version: adapter.version,
					})),
					notices: [],
				},
				wording: {},
			},
		};
	}
	return payload;
};

const PURPOSES = [
	'necessary',
	'functionality',
	'experience',
	'analytics',
	'marketing',
] as const satisfies readonly AllConsentNames[];

/** Evaluates `has(target)` against a first-paint boot's open gate set. */
export const hasInFirstPaint = function hasInFirstPaint(
	boot: SessionFirstPaintBoot,
	target: HasTarget | HasCondition<AllConsentNames>
): boolean {
	return firstPaintViewHas(bootToFirstPaintPayload(boot), target);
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
		branding: boot.init.branding ?? base.branding,
		contract: 2 as const,
		effectivePermissions: Object.freeze(effectivePermissions),
		evaluatedAt: boot.now ?? 0,
		experiment: boot.experiment
			? { arm: boot.experiment.arm, id: boot.experiment.id }
			: null,
		firstLayer: boot.firstLayer,
		gates,
		model: 'policies' as const,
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
			pendingOptBackIns: [],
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
			hash: boot.init.policy.hash,
			notices: boot.init.policy.notices,
			rights: boot.init.policy.rights,
			settings: boot.init.policy.settings as NonNullable<
				ControllerSession['view']
			>['policy']['settings'],
		},
		services: boot.init.envelopeInputs.services,
		wording: boot.init.wording,
	};

	const envelope: SurfaceEnvelope =
		boot.envelope.firstLayer === boot.firstLayer
			? boot.envelope
			: { ...boot.envelope, firstLayer: boot.firstLayer };
	const gateView = firstPaintGateView(bootToFirstPaintPayload(boot));

	return {
		acknowledge: refused,
		cancel: noop,
		capture: () => null,
		confirm: refused,
		dismiss: refused,
		envelope,
		has: (target) =>
			firstPaintViewHas(
				gateView,
				target as HasTarget | HasCondition<AllConsentNames>
			),
		markDelivered: noop,
		pendingOptBackIns: [],
		press: refused,
		save: refused,
		slotText: (slot) => slots.get(slot) ?? null,
		subscribe: () => noop,
		view,
	};
};
