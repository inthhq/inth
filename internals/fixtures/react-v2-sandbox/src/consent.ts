/**
 * The contract-2 wiring for one scenario: a consent runtime whose
 * contract runs a session kernel over the mocked backend, with the
 * runtime's script loader, iframe blocker and network blocker reading its
 * gates. `App` hands the runtime to `InthProvider` and the session to
 * `ConsentSessionProvider`, which renders the stock components from the
 * session's envelope.
 */
import type { ConsentKernel } from '@inth/sdk/engine';
import { createConsentRuntime } from '@inth/sdk/runtime';
import type { ConsentRuntime, RuntimeContract } from '@inth/sdk/runtime';
import {
	createConsentSession,
	createManifestTransport,
	createSessionKernel,
	createV2Transport,
	offlinePolicyFromManifest,
} from '@inth/sdk/session';
import type { ConsentSession, ConsentSessionOptions } from '@inth/sdk/session';

import { sandboxManifest, sandboxWording } from './manifest';
import { backendURLFor } from './scenarios';
import type { Scenario } from './scenarios';

export interface Sandbox {
	scenario: Scenario;
	runtime: ConsentRuntime;
	kernel: ConsentKernel;
	session: ConsentSession;
}

export const DEMO_BEACON_PATH = '/demo/beacon.json';

const sessionOptions = function sessionOptions(
	scenario: Scenario
): Omit<ConsentSessionOptions, 'contract'> {
	const readGpc = () => scenario.gpc;
	const backendURL = backendURLFor(scenario.id);
	if (scenario.mode === 'manifest') {
		// Without the territory the table answers only when every territory
		// gets the same row, and the transport falls back to hosted `/init`.
		return {
			readGpc,
			transport: createManifestTransport({
				backendURL,
				territory: scenario.place,
			}),
		};
	}
	if (scenario.mode === 'offline') {
		return {
			policy: offlinePolicyFromManifest(sandboxManifest(), {
				territory: scenario.place,
				wording: {
					en: sandboxWording('en'),
					es: sandboxWording('es'),
				},
			}),
			readGpc,
		};
	}
	return { readGpc, transport: createV2Transport({ backendURL }) };
};

/**
 * `policyPacks()` with the scenario's transport and GPC, keeping the
 * session the kernel creates so the page can read it.
 */
const sandboxContract = function sandboxContract(
	scenario: Scenario,
	keep: (session: ConsentSession) => void
): RuntimeContract {
	return {
		contract: 2,
		createKernel: (config) =>
			createSessionKernel(
				{
					...config,
					initialPrivacySignals: { gpc: scenario.gpc },
					session: sessionOptions(scenario),
				},
				{
					createSession: (options) => {
						const created = createConsentSession(options);
						keep(created);
						return created;
					},
				}
			),
	};
};

export const startSandbox = async function startSandbox(
	scenario: Scenario
): Promise<Sandbox> {
	let created: ConsentSession | null = null;
	const runtime = createConsentRuntime({
		contract: sandboxContract(scenario, (session) => {
			created = session;
		}),
		networkBlocker: {
			rules: [
				{
					category: 'marketing',
					domain: window.location.hostname,
					pathIncludes: DEMO_BEACON_PATH,
					service: 'crm',
				},
			],
		},
		projectUrl: backendURLFor(scenario.id),
		scripts: [
			{
				category: 'measurement',
				id: 'posthog-demo',
				service: 'posthog',
				src: '/demo/posthog.js',
			},
		],
	});
	runtime.start();
	// The runtime's own init is the same one: the session starts once.
	await runtime.kernel.commands.init();
	const session = created as ConsentSession | null;
	if (!session) {
		throw new Error('The session kernel created no session');
	}
	return { kernel: runtime.kernel, runtime, scenario, session };
};
