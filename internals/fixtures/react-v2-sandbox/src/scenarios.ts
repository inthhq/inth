/**
 * The sandbox's scenarios, shared by the page and the mock backend. Each
 * one is a place from the conformance `/init` fixtures, a GPC setting and
 * how the session reaches its policy.
 */
import type { V2Place } from '@inth/conformance/fixtures/v2-envelopes';

export type ScenarioId =
	| 'opt-in'
	| 'opt-out-gpc'
	| 'manifest'
	| 'offline'
	| 'policy-update';

export interface Scenario {
	id: ScenarioId;
	label: string;
	place: V2Place;
	/** What the page reports as `navigator.globalPrivacyControl`. */
	gpc: boolean;
	/**
	 * `hosted`: `/init`, `/state` and `/commands` on the mock backend.
	 * `manifest`: the policy from `/manifest` and `/context`, writes to the
	 * mock backend. `offline`: a bundled manifest and no backend at all.
	 */
	mode: 'hosted' | 'manifest' | 'offline';
	summary: string;
}

export const SCENARIOS: readonly Scenario[] = [
	{
		gpc: false,
		id: 'opt-in',
		label: 'Opt-in region (DE)',
		mode: 'hosted',
		place: 'DE',
		summary:
			'ePrivacy consent: every service stays blocked until the visitor accepts it.',
	},
	{
		gpc: true,
		id: 'opt-out-gpc',
		label: 'Opt-out region with GPC (US-CA)',
		mode: 'hosted',
		place: 'US-CA',
		summary:
			'CCPA notice and "Your Privacy Choices". GPC is on, so sharing for Google Ads is opted out.',
	},
	{
		gpc: false,
		id: 'manifest',
		label: 'Manifest mode (GB)',
		mode: 'manifest',
		place: 'GB',
		summary:
			'The policy comes from the shared manifest and /context; choices still go to /commands.',
	},
	{
		gpc: false,
		id: 'offline',
		label: 'Offline, bundled manifest (DE)',
		mode: 'offline',
		place: 'DE',
		summary:
			'No backend: the policy comes from a bundled table and acts stay in the outbox.',
	},
	{
		gpc: false,
		id: 'policy-update',
		label: 'Policy-pack update (DE)',
		mode: 'hosted',
		place: 'DE',
		summary:
			'Starts with measurement only. Publishing the update adds marketing services and re-prompts.',
	},
];

export const DEFAULT_SCENARIO: ScenarioId = 'opt-in';

export const scenarioById = function scenarioById(
	id: string | null | undefined
): Scenario | undefined {
	return SCENARIOS.find((scenario) => scenario.id === id);
};

/** The mock backend's base URL for a scenario. */
export const backendURLFor = (id: ScenarioId): string => `/mock/${id}`;
