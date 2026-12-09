import type { OptionalConsentCategory } from '../protocol/consent-vocabulary.model';
import {
	connectConsentState,
	normalizeCategoryMapping,
	optionalCategory,
	settleAll,
} from './connect-consent-integration';
import type {
	AnalyticsIntegrationOptions,
	ConsentIntegration,
} from './connect-consent-integration';

/** Map from optional Inth categories to RudderStack consent IDs. */
export type RudderStackCategoryMapping = Partial<
	Record<OptionalConsentCategory, readonly string[]>
>;

/** Per-destination consent state passed to RudderStack's consent filter. */
export interface RudderStackConsent {
	/** Whether each mapped consent ID is allowed (`true`) or denied (`false`). */
	readonly categories: Readonly<Record<string, boolean>>;
	/** Sorted consent IDs currently allowed. */
	readonly allowedConsentIds: readonly string[];
	/** Sorted consent IDs currently denied. */
	readonly deniedConsentIds: readonly string[];
}

/** The RudderStack functions supplied by the app. No vendor dependency is loaded. */
export interface RudderStackClient {
	/** Apply RudderStack's opt-out flag (`true` stops collection, `false` resumes). */
	putOptOut: (optOut: boolean) => void | Promise<void>;
	/** Optional callback updating RudderStack's destination consent filter. */
	setConsent?: (consent: RudderStackConsent) => void | Promise<void>;
}

/** Options for {@link connectRudderStack}. */
export interface RudderStackOptions extends AnalyticsIntegrationOptions {
	/**
	 * Optional map from Inth optional categories to RudderStack consent IDs.
	 * When omitted, gates on `category` (defaulting to `'analytics'`).
	 */
	readonly categoryMapping?: RudderStackCategoryMapping;
}

/**
 * Keep RudderStack mobile opt-out (`putOptOut` / `optOut`) and optional
 * destination consent mapping in sync with Inth consent.
 *
 * Without `categoryMapping`, gates `putOptOut` on `category` (default
 * `'analytics'`). With `categoryMapping`, maps each Inth category to one or
 * more RudderStack consent IDs and opts out whenever no mapped ID is allowed.
 * When `setConsent` is supplied, updates the destination map before opting in
 * on grant, and opts out before sending all-denied IDs on withdrawal.
 *
 * @param rudderStack - App-owned wrapper around `@rudderstack/rudder-sdk-react-native`.
 * @param options - Category or category mapping, error handler and optional client.
 * @returns An app-lifetime connection.
 * @example
 * ```ts
 * const consent = connectRudderStack(rudderStackClient, { onError: reportError });
 * await consent.ready;
 * ```
 */
export const connectRudderStack = (
	rudderStack: RudderStackClient,
	options: RudderStackOptions
): ConsentIntegration => {
	const mapping =
		options.categoryMapping ??
		(() => {
			const category = optionalCategory(options, 'analytics');
			return { [category]: [category] } as RudderStackCategoryMapping;
		})();
	const { categories, requirements } = normalizeCategoryMapping(mapping);
	return connectConsentState(
		options,
		categories,
		(isAllowed) => {
			const map: Record<string, boolean> = {};
			const allowedConsentIds: string[] = [];
			const deniedConsentIds: string[] = [];
			for (const [id, required] of requirements) {
				const allowed = required.every(isAllowed);
				map[id] = allowed;
				if (allowed) {
					allowedConsentIds.push(id);
				} else {
					deniedConsentIds.push(id);
				}
			}
			return {
				consent: {
					allowedConsentIds,
					categories: map,
					deniedConsentIds,
				} satisfies RudderStackConsent,
				optOut: allowedConsentIds.length === 0,
			};
		},
		async (current, previous) => {
			const state = current();
			if (state.optOut) {
				await settleAll([
					() => rudderStack.putOptOut(true),
					...(rudderStack.setConsent
						? [() => rudderStack.setConsent?.(state.consent)]
						: []),
				]);
				return state;
			}
			if (rudderStack.setConsent) {
				await rudderStack.setConsent(current().consent);
			}
			const now = current();
			if (now.optOut) {
				await settleAll([
					() => rudderStack.putOptOut(true),
					...(rudderStack.setConsent
						? [() => rudderStack.setConsent?.(now.consent)]
						: []),
				]);
				return now;
			}
			if (previous?.optOut !== false) {
				await rudderStack.putOptOut(false);
				const after = current();
				if (after.optOut) {
					await settleAll([
						() => rudderStack.putOptOut(true),
						...(rudderStack.setConsent
							? [() => rudderStack.setConsent?.(after.consent)]
							: []),
					]);
					return after;
				}
			}
			return now;
		}
	);
};
