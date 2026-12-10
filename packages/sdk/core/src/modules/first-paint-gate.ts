/**
 * First-paint view and script gate evaluation for contract 2.
 *
 * Turns a serializable {@link FirstPaintPayload} into the {@link KeySource}
 * shape {@link declarationGate} reads so the server-start plan, the
 * stored-choice check (`firstPaintStoredChoiceCheck`) and React's
 * script-loader preload (`shouldPreloadScriptLoader`) all ask the one
 * shared gate rule.
 *
 * Imports no engine code: the server-start bundle and `@inth/react` reach
 * this module without pulling `@inth/policies` into browser chunks.
 *
 * @packageDocumentation
 */

import type {
	FirstPaintPayload,
	SnapshotAdapter,
	SnapshotGate,
	SnapshotPolicy,
} from '../consent-kernel.model';
import type { AllConsentNames } from '../consent/consent-types';
import type { HasCondition } from '../libs/has';
import type { Script } from '../libs/script-loader/script.model';
import { codeVendorsOf, gateHas } from '../session/gate-has';
import type { HasTarget, LegacyCondition } from '../session/has';
import type { FirstPaint } from '../session/server';
import { loaderRuleOf } from './catalogue-rule';
import { declarationGate, iabNeedsFrom } from './gate-key';
import type { DeclarationGate, GateDeclaration, KeySource } from './gate-key';

const OPEN_GATE: SnapshotGate = Object.freeze({
	nextChangeAt: null,
	open: true,
	reasons: Object.freeze([]),
});

const CLOSED_GATE: SnapshotGate = Object.freeze({
	nextChangeAt: null,
	open: false,
	reasons: Object.freeze([]),
});

const NO_GATES: ReadonlyMap<string, SnapshotGate> = new Map();

/**
 * Builds the {@link KeySource} view {@link declarationGate} reads from a
 * server first paint: open keys from `paint.open`, closed keys from
 * `paint.operations` less `paint.open`, `registration`, and any policy
 * adapters carried on `paint.surface`.
 *
 * A first paint carries no IAB vendor check (`iabVendorCheck: null`), so
 * under an `iab-tcf` policy any script with IAB fields stays closed until
 * the browser engine runs.
 *
 * @internal
 */
export const firstPaintGateView = function firstPaintGateView(
	paint: FirstPaintPayload
): KeySource {
	const open = new Set(paint.open);
	const openGate: SnapshotGate =
		paint.nextChangeAt === null
			? OPEN_GATE
			: Object.freeze({
					nextChangeAt: paint.nextChangeAt,
					open: true,
					reasons: Object.freeze([]),
				});
	const gates = new Map<string, SnapshotGate>();
	for (const key of paint.operations) {
		gates.set(key, open.has(key) ? openGate : CLOSED_GATE);
	}
	for (const key of paint.open) {
		if (!gates.has(key)) {
			gates.set(key, openGate);
		}
	}
	const adapters =
		(paint.surface?.view?.policy?.adapters as
			| readonly SnapshotAdapter[]
			| undefined) ??
		(
			paint.init?.view as
				| { policy?: { adapters?: readonly SnapshotAdapter[] } }
				| undefined
		)?.policy?.adapters;
	const policy: {
		adapters?: readonly SnapshotAdapter[];
		engine: string;
		operations: SnapshotPolicy['operations'];
	} = {
		engine: 'e1',
		operations: paint.operations.map((key) => {
			const isSynth = key.startsWith('purpose:');
			return {
				key,
				purposes: isSynth ? [key.slice('purpose:'.length)] : [],
				service: isSynth ? null : (key.split('/')[0] ?? null),
			};
		}),
	};
	if (adapters !== undefined) {
		policy.adapters = adapters;
	}
	return {
		codeServices: null,
		gates,
		iabVendorCheck: null,
		policy,
		registration: paint.registration ?? null,
	};
};

const isFirstPaintPayload = (
	value: FirstPaintPayload | KeySource
): value is FirstPaintPayload => 'contract' in value;

/**
 * Evaluates a declared script's contract-2 consent gate against a first
 * paint (or a pre-built {@link firstPaintGateView}) by calling the shared
 * {@link declarationGate} rule and {@link gateHas} for category trees.
 *
 * Does not apply `alwaysLoad` short-circuiting, so callers such as the
 * server-start plan receive the real consent state while still deciding
 * whether `alwaysLoad` starts the script.
 *
 * @internal
 */
export const firstPaintScriptGate = function firstPaintScriptGate(
	script: Script,
	paintOrView: FirstPaintPayload | KeySource
): DeclarationGate {
	const view = isFirstPaintPayload(paintOrView)
		? firstPaintGateView(paintOrView)
		: paintOrView;
	const load = loaderRuleOf(script);
	// No native signal adapter has run at first paint, so a catalogue `anyOf` reads as `allOf`.
	const declaration: GateDeclaration = {
		alwaysLoad: script.alwaysLoad,
		category: script.category,
		iab: iabNeedsFrom(script),
		load: load && 'anyOf' in load ? { allOf: load.anyOf } : load,
		operation: script.operation,
		purpose: script.purpose,
		service: script.service,
		vendor: script.vendor,
	};
	return declarationGate(
		declaration,
		view,
		(
			condition: HasCondition<AllConsentNames>,
			leafKey: (purpose: AllConsentNames) => string
		) =>
			gateHas(
				{
					available: view.policy !== null,
					contract: 2,
					gates: view.gates ?? NO_GATES,
					leafKey,
					registration: view.registration ?? undefined,
				},
				condition
			)
	);
};

/**
 * Whether a declared script should run at first paint: `alwaysLoad`, or
 * its contract-2 gate is open according to {@link firstPaintScriptGate}.
 *
 * @internal
 */
export const isFirstPaintScriptOpen = function isFirstPaintScriptOpen(
	script: Script,
	paintOrView: FirstPaintPayload | KeySource
): boolean {
	return (
		script.alwaysLoad === true || firstPaintScriptGate(script, paintOrView).open
	);
};

export { isFirstPaintRemoteScriptOpen } from './remote-first-paint';

/**
 * Evaluates `has(target)` against a first-paint payload or pre-built
 * {@link firstPaintGateView}, including deprecated contract-1 category trees,
 * for framework adapters before the live session runs.
 *
 * @internal
 */
export const firstPaintViewHas = function firstPaintViewHas(
	paintOrView: FirstPaintPayload | KeySource,
	target: HasTarget | LegacyCondition
): boolean {
	if (
		target === null ||
		(typeof target !== 'string' && typeof target !== 'object')
	) {
		return false;
	}
	const view = isFirstPaintPayload(paintOrView)
		? firstPaintGateView(paintOrView)
		: paintOrView;
	const codeServices = view.codeServices ?? undefined;
	return gateHas(
		{
			available: view.policy !== null,
			codeServices,
			codeVendors: codeServices ? codeVendorsOf(codeServices) : undefined,
			contract: 2,
			gates: view.gates ?? NO_GATES,
			registration: view.registration ?? undefined,
		},
		target
	);
};

const isFullFirstPaint = (
	value: FirstPaint | FirstPaintPayload
): value is FirstPaint => 'gates' in value && 'init' in value;

/**
 * Evaluates whether a purpose, policy-declared service, or service operation
 * is open on a server-resolved first paint (`FirstPaint` from
 * `resolveFirstPaint()` or `FirstPaintPayload` from `firstPaintForRequest()`
 * or `resolveConsent().initialFirstPaint`).
 *
 * Purposes read `site-<purpose>` when declared by the policy, else
 * `purpose:<purpose>`. Services declared only in code (not registered in the
 * policy) and IAB TCF vendor checks stay closed until the browser session
 * runs, with no development warning.
 */
export const firstPaintHas = function firstPaintHas(
	paint: FirstPaint | FirstPaintPayload,
	target: HasTarget
): boolean {
	return isFullFirstPaint(paint)
		? paint.has(target)
		: firstPaintViewHas(paint, target);
};
