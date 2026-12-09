import type { OptionalConsentCategory } from '../protocol/consent-vocabulary.model';
import {
	connectConsentState,
	normalizeCategoryMapping,
	settleAll,
} from './connect-consent-integration';
import type {
	AnalyticsIntegrationOptions,
	ConsentIntegration,
} from './connect-consent-integration';

/** Map from optional Inth categories to Segment consent category IDs. */
export type SegmentCategoryMapping = Partial<
	Record<OptionalConsentCategory, readonly string[]>
>;

/** Default 1:1 mapping from each optional Inth category to its own name. */
const DEFAULT_SEGMENT_CATEGORY_MAPPING: SegmentCategoryMapping = {
	analytics: ['analytics'],
	experience: ['experience'],
	functionality: ['functionality'],
	marketing: ['marketing'],
};

/** The Segment functions supplied by the app. No vendor dependency is loaded. */
export interface SegmentClient {
	/** Update Segment's `categoryPreferences` map (`{ [categoryId]: boolean }`). */
	setCategoryPreferences: (
		preferences: Readonly<Record<string, boolean>>
	) => void | Promise<void>;
	/** Optional callback enabling or disabling the Segment client. */
	setEnabled?: (enabled: boolean) => void | Promise<void>;
}

/** Options for {@link connectSegment}. */
export interface SegmentOptions extends Pick<
	AnalyticsIntegrationOptions,
	'client' | 'onError'
> {
	/**
	 * Map from optional Inth categories to Segment consent category IDs.
	 * Defaults to mapping each optional category to its own name.
	 */
	readonly categoryMapping?: SegmentCategoryMapping;
}

/**
 * Keep Segment mobile destination consent (`categoryPreferences`) and optional
 * SDK enable state in sync with Inth's per-category permissions.
 *
 * Maps each optional Inth category in `categoryMapping` to one or more Segment
 * consent category IDs. Pending, denied and disconnected states set every
 * mapped ID to `false`. When `setEnabled` is supplied, Segment is enabled only
 * while at least one mapped category is granted, applying preferences before
 * enabling and disabling before sending all-false preferences on withdrawal.
 *
 * @param segment - App-owned wrapper around `@segment/analytics-react-native`.
 * @param options - Category mapping, error handler and optional native client.
 * @returns An app-lifetime connection.
 * @example
 * ```ts
 * const consent = connectSegment(segmentClient, { onError: reportError });
 * await consent.ready;
 * ```
 */
export const connectSegment = (
	segment: SegmentClient,
	options: SegmentOptions
): ConsentIntegration => {
	const { categories, requirements } = normalizeCategoryMapping(
		options.categoryMapping ?? DEFAULT_SEGMENT_CATEGORY_MAPPING
	);
	return connectConsentState(
		options,
		categories,
		(isAllowed) => {
			const preferences: Record<string, boolean> = {};
			let enabled = false;
			for (const [id, required] of requirements) {
				const allowed = required.every(isAllowed);
				preferences[id] = allowed;
				if (allowed) {
					enabled = true;
				}
			}
			return { enabled, preferences };
		},
		async (current, previous) => {
			const state = current();
			if (!state.enabled) {
				await settleAll([
					...(segment.setEnabled ? [() => segment.setEnabled?.(false)] : []),
					() => segment.setCategoryPreferences(state.preferences),
				]);
				return state;
			}
			await segment.setCategoryPreferences(current().preferences);
			const now = current();
			if (!now.enabled) {
				await settleAll([
					...(segment.setEnabled ? [() => segment.setEnabled?.(false)] : []),
					() => segment.setCategoryPreferences(now.preferences),
				]);
				return now;
			}
			if (previous?.enabled !== true && segment.setEnabled) {
				await segment.setEnabled(true);
				const after = current();
				if (!after.enabled) {
					await settleAll([
						() => segment.setEnabled?.(false),
						() => segment.setCategoryPreferences(after.preferences),
					]);
					return after;
				}
			}
			return now;
		}
	);
};
