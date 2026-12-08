import type { CONSENT_CATEGORY } from '@inth/sdk/consent-record';
import { contractTwoHas } from '@inth/sdk/engine';
import type { HasTarget, LegacyCondition } from '@inth/sdk/engine';
import { staticBannerHas } from '@inth/sdk/runtime/deferred-boot';
import { contractTwoGates } from '@inth/sdk/runtime/page-globals';
import { computed, inject, toValue } from 'vue';
import type { ComputedRef, MaybeRefOrGetter } from 'vue';

import { useSessionSurface } from '../session-surface';
import type { SessionSurface } from '../session-surface';
import { symbolKernelContext } from '../utils/consent-symbols.model';
import {
	useConsentKernel,
	useConsentKernelContext,
} from './use-consent-context';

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
 * the one `has()` every framework shares, backed by the policies session.
 *
 * @param target - A purpose (`'analytics'`), `{ service }` or
 * `{ service, operation }`, or a ref or getter of one.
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
		if (contractTwoGates() === null) {
			return staticBannerHas(context.snapshot.value, value);
		}
		return contractTwoHas(context.snapshot.value, value);
	});
};

/**
 * Whether one service / vendor may load: shorthand for
 * `useHas({ service: vendorId })`.
 *
 * @param vendorId - Service or vendor id declared in the active policy.
 * @returns A computed `true` while the service's gate is open.
 */
const useVendorAllowed = function useVendorAllowed(
	vendorId: string
): ComputedRef<boolean> {
	return useHas(() => ({ service: vendorId }));
};

export type ConsentSaveInput = CONSENT_CATEGORY[] | 'all' | 'none';

/** Bundlers replace `process.env.NODE_ENV` at build time. */
declare const process: { env: { NODE_ENV?: string } };

let warnedSave = false;

/**
 * `useConsentSave()` on the policies session: all or none presses the first
 * layer's accept-all or reject-all; otherwise every purpose switch is saved
 * on or off, with the view on screen.
 */
const saveThroughSession = function saveThroughSession(
	surface: SessionSurface,
	categories: ConsentSaveInput
) {
	if (process.env.NODE_ENV !== 'production' && !warnedSave) {
		warnedSave = true;
		console.warn(
			'[inth] useConsentSave() is deprecated on the policies session. Press envelope controls with useControl() or the Control primitive instead.'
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
		if (surface.value?.envelope) {
			return saveThroughSession(surface.value, categories);
		}
		if (categories === 'all' || categories === 'none') {
			return kernel.commands.save(categories);
		}
		const selected = new Set(categories);
		const next: Partial<Record<CONSENT_CATEGORY, boolean>> = {};
		for (const category of [
			'functionality',
			'experience',
			'analytics',
			'marketing',
		] as const) {
			next[category] = selected.has(category);
		}
		return kernel.commands.save(next);
	};
};

// Single grouped export: keeps unimport/mlly's export scanner consistent.
export {
	useConsent,
	useConsentSave,
	useHas,
	useHasConsent,
	useStoredConsent,
	useVendorAllowed,
};
