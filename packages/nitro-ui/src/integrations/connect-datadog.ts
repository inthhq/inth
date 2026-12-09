import type { ConsentDecision } from '../lib/consent-selectors.model';
import {
	connectSnapshotState,
	optionalCategory,
} from './connect-consent-integration';
import type {
	AnalyticsIntegrationOptions,
	ConsentIntegration,
} from './connect-consent-integration';

/**
 * The Datadog SDK tracking consent value {@link connectDatadog} sets.
 * Map to `TrackingConsent.GRANTED`, `TrackingConsent.NOT_GRANTED`, or
 * `TrackingConsent.PENDING`.
 */
export type DatadogTrackingConsent = 'granted' | 'notGranted' | 'pending';

/** The Datadog function supplied by the app. No vendor dependency is loaded. */
export interface DatadogClient {
	/** Apply Datadog's tracking consent. */
	setTrackingConsent: (consent: DatadogTrackingConsent) => void | Promise<void>;
}

const toDatadogConsent = (
	decision: ConsentDecision
): DatadogTrackingConsent => {
	if (decision === 'granted') {
		return 'granted';
	}
	return decision === 'pending' ? 'pending' : 'notGranted';
};

/**
 * Keep the Datadog SDK's `TrackingConsent` in sync with one native category.
 *
 * Maps `ConsentDecision` 1:1 to {@link DatadogTrackingConsent}: `'granted'`
 * becomes `'granted'`, `'denied'` becomes `'notGranted'`, and `'pending'`
 * becomes `'pending'`. Analytics is the default category. Disconnecting sets
 * `'notGranted'`.
 *
 * @param datadog - App-owned wrapper around the Datadog SDK.
 * @param options - Category, error handler and optional native client.
 * @returns An app-lifetime connection.
 */
export const connectDatadog = (
	datadog: DatadogClient,
	options: AnalyticsIntegrationOptions
): ConsentIntegration => {
	const category = optionalCategory(options, 'analytics');
	return connectSnapshotState(
		options,
		[category],
		(reader) => toDatadogConsent(reader.decision(category)),
		async (current) => {
			const consent = current();
			await datadog.setTrackingConsent(consent);
			const after = current();
			if (consent === 'granted' && after !== 'granted') {
				await datadog.setTrackingConsent(after);
				return after;
			}
			return consent;
		}
	);
};
