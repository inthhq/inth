import type {
	ConsentClient,
	ConsentUIHandle,
	ConsentUIOptions,
} from '../consent-client.model';
import { mountSessionIABUI } from './mount-session-iab-ui';

/**
 * Mount IAB TCF UI alongside the ordinary policies session UI for non-IAB regions.
 * @returns The shared UI host and its teardown.
 */
export const mountIABConsentUI = (
	client: ConsentClient,
	options: ConsentUIOptions = {}
): ConsentUIHandle => mountSessionIABUI(client, options);
