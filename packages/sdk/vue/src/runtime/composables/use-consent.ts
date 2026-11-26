import type { CONSENT_CATEGORY } from '@inth/sdk/consent-record';
import type { HasTarget, LegacyCondition } from '@inth/sdk/engine';
import { contractTwoHas, hasIn, isVendorAllowed } from '@inth/sdk/engine';
import { computed, inject, toValue } from 'vue';
import type { ComputedRef, MaybeRefOrGetter } from 'vue';

import { useSessionSurface } from '../session-surface';
import type { SessionSurface } from '../session-surface';
import { symbolKernelContext } from '../utils/consent-symbols.model';
import {
	useConsentKernel,
	useConsentKernelContext,
} from './use-consent-kernel';

const useStoredConsent = function useStoredConsent() {
	return useConsentKernelContext().storedConsent;
};

const useConsent = function useConsent() {
	const context = useConsentKernelContext();
	return computed(() => context.snapshot.value.effectivePermissions);
};

const useHasConsent = function useHasConsent() {
	const context = useConsentKernelContext();
	const permissions = computed(
		() => context.snapshot.value.effectivePermissions
	);
	// Same list, same array: subscribers re-render only when a category
	// actually changes, not on every kernel update.
	return computed<CONSENT_CATEGORY[]>((previous) => {
		const next = Object.entries(permissions.value)
			.filter(([, enabled]) => enabled)
			.map(([category]) => category as CONSENT_CATEGORY);
		return previous &&
			previous.length === next.length &&
			previous.every((category, index) => category === next[index])
			? previous
			: next;
	});
};

/**
 * Whether a purpose, a service or one of a service's operations may run:
 * the one `has()` every framework shares. Inside a contract 2 consent
 * session (`provideConsentSession`) it is the session's `has()`
 * (impl/sdk.md §3.5), so it agrees with the banner. Otherwise it reads the
 * kernel snapshot at the snapshot's own clock, and is `false` with no
 * kernel either.
 *
 * @param target - A purpose (`'measurement'`), `{ service }` or
 * `{ service, operation }`, or a ref or getter of one. A category
 * condition still works and is deprecated.
 * @returns A computed `true` while the target's gate is open.
 * @example
 * ```ts
 * const analytics = useHas({ service: 'posthog' });
 * ```
 */
const useHas = function useHas(
	target: MaybeRefOrGetter<HasTarget | LegacyCondition>
): ComputedRef<boolean> {
	const surface = useSessionSurface();
	const context = inject(symbolKernelContext, null);
	return computed(() => {
		const value = toValue(target);
		if (surface.value) {
			return surface.value.session.has(value);
		}
		if (!context) {
			return false;
		}
		const snapshot = context.snapshot.value;
		return hasIn(snapshot, value, snapshot.evaluatedAt);
	});
};

/**
 * Whether one vendor may load: it is declared, its category condition
 * passes, and outside IAB the visitor has not turned it off. Under
 * contract 2 the vendor id is a service id: `useHas({ service: vendorId })`.
 *
 * @param vendorId - Vendor id as declared in `vendors`, on a script or by
 * the backend.
 * @returns A computed `true` while the vendor may load. An id nothing
 * declares, such as a typo, stays `false` and logs a development warning.
 * @example
 * ```ts
 * const youtubeAllowed = useVendorAllowed('youtube');
 * ```
 */
const useVendorAllowed = function useVendorAllowed(
	vendorId: string
): ComputedRef<boolean> {
	const context = useConsentKernelContext();
	return computed(() => {
		const snapshot = context.snapshot.value;
		return snapshot.contract === 2
			? contractTwoHas(snapshot, { service: vendorId })
			: isVendorAllowed(snapshot, vendorId, snapshot.evaluatedAt);
	});
};

export type ConsentSaveInput = CONSENT_CATEGORY[] | 'all' | 'none';

/** Bundlers replace `process.env.NODE_ENV` at build time. */
declare const process: { env: { NODE_ENV?: string } };

let warnedSave = false;

/**
 * `useConsentSave()` under a contract-2 session (impl/sdk.md §4.5): all or
 * none presses the first layer's accept-all or reject-all; otherwise every
 * purpose switch is saved on or off, with the view on screen.
 */
const saveThroughSession = function saveThroughSession(
	surface: SessionSurface,
	categories: ConsentSaveInput
) {
	if (process.env.NODE_ENV !== 'production' && !warnedSave) {
		warnedSave = true;
		console.warn(
			'[inth] useConsentSave() is deprecated under a contract-2 session. Press the envelope controls with useControl() or the Control primitive instead.'
		);
	}
	const controls = surface.envelope?.controls ?? [];
	const bulk =
		categories === 'all' || categories === 'none'
			? controls.find(
					(c) => c.kind === (categories === 'all' ? 'accept-all' : 'reject-all')
				)
			: undefined;
	if (bulk) {
		const bound =
			bulk.layer === 'first' && surface.banner
				? surface.banner.actions
				: surface.actions;
		return bound.as('custom-ui').press(bulk.id);
	}
	const selected = new Set<string>(Array.isArray(categories) ? categories : []);
	const draft = new Map(
		controls
			.filter((c) => c.kind === 'purpose-switch')
			.map((c) => [
				c.id,
				categories === 'all' ||
					(c.purposes ?? []).some((purpose) => selected.has(purpose)),
			])
	);
	const capture = surface.view?.capture;
	return surface.session.save({
		draft,
		source: 'custom-ui',
		...(capture ? { view: capture } : undefined),
	});
};

const useConsentSave = function useConsentSave() {
	const kernel = useConsentKernel();
	const surface = useSessionSurface();

	return (categories: ConsentSaveInput) => {
		if (surface.value) {
			return saveThroughSession(surface.value, categories);
		}
		const snapshot = kernel.getSnapshot();
		const available = [
			'necessary' as const,
			...(snapshot.evaluationPolicy.choiceScope ?? snapshot.policyRule.scope),
		];
		if (categories === 'all' || categories === 'none') {
			return kernel.commands.save(categories, { categories: available });
		}

		const selected = new Set(categories);

		const next = {} as Record<CONSENT_CATEGORY, boolean>;
		for (const category of available) {
			next[category] = category === 'necessary' || selected.has(category);
		}
		return kernel.commands.save(next);
	};
};

// Single grouped export: unimport/mlly's export scanner skipped ALTERNATING
// inline `export function` declarations in the built output (kept #2/#4,
// dropped #1/#3 -> useHasConsent/useStoredConsent undefined at runtime in
// consumers). One export statement sidesteps the parser bug.
export {
	useConsent,
	useConsentSave,
	useHas,
	useHasConsent,
	useStoredConsent,
	useVendorAllowed,
};
