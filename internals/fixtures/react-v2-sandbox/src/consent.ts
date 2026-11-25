/**
 * The contract-2 wiring for one scenario: a session kernel over the mocked
 * backend, the stock banner, preference centre and trigger rendered from
 * its envelope by `createSessionSurfaces`, and the script loader, iframe
 * blocker and network blocker reading its gates.
 */
import {
	createConsentClient,
	createSessionSurfaces,
	mountConsentUI,
} from '@inth/sdk-browser';
import type { ConsentClient, ConsentUIHandle } from '@inth/sdk-browser';
import { testing } from '@inth/sdk-browser/testing';
import type { ConsentKernel } from '@inth/sdk-core';
import { createIframeBlocker } from '@inth/sdk-core/modules/iframe-blocker';
import { createNetworkBlocker } from '@inth/sdk-core/modules/network-blocker';
import { createScriptLoader } from '@inth/sdk-core/modules/script-loader';
import {
	createConsentSession,
	createManifestTransport,
	createSessionKernel,
	createV2Transport,
	offlinePolicyFromManifest,
} from '@inth/sdk-core/session';
import type {
	ConsentSession,
	ConsentSessionOptions,
} from '@inth/sdk-core/session';

import { sandboxManifest } from './manifest';
import { backendURLFor } from './scenarios';
import type { Scenario } from './scenarios';

export interface Sandbox {
	scenario: Scenario;
	kernel: ConsentKernel;
	session: ConsentSession;
	/** Hosts the stock UI: it opens and closes the preference centre. */
	client: ConsentClient;
	ui: ConsentUIHandle;
}

export const DEMO_BEACON_PATH = '/demo/beacon.json';

const sessionOptions = function sessionOptions(
	scenario: Scenario
): Omit<ConsentSessionOptions, 'contract'> {
	const readGpc = () => scenario.gpc;
	const backendURL = backendURLFor(scenario.id);
	if (scenario.mode === 'manifest') {
		return { readGpc, transport: createManifestTransport({ backendURL }) };
	}
	if (scenario.mode === 'offline') {
		return {
			policy: offlinePolicyFromManifest(sandboxManifest(), {
				territory: scenario.place,
			}),
			readGpc,
		};
	}
	return { readGpc, transport: createV2Transport({ backendURL }) };
};

const startGating = function startGating(kernel: ConsentKernel): void {
	createScriptLoader({
		kernel,
		scripts: [
			{
				category: 'measurement',
				id: 'posthog-demo',
				service: 'posthog',
				src: '/demo/posthog.js',
			},
		],
	});
	// Gates `<iframe data-inth-service>` elements the page renders.
	createIframeBlocker({ kernel });
	createNetworkBlocker({
		kernel,
		rules: [
			{
				category: 'marketing',
				domain: window.location.hostname,
				pathIncludes: DEMO_BEACON_PATH,
				service: 'crm',
			},
		],
	});
};

export const startSandbox = async function startSandbox(
	scenario: Scenario
): Promise<Sandbox> {
	let created: ConsentSession | null = null;
	const kernel = createSessionKernel(
		{
			initialPrivacySignals: { gpc: scenario.gpc },
			session: sessionOptions(scenario),
		},
		{
			createSession: (options) => {
				created = createConsentSession(options);
				return created;
			},
		}
	);
	await kernel.commands.init();
	const session = created as ConsentSession | null;
	if (!session) {
		throw new Error('The session kernel created no session');
	}
	startGating(kernel);

	// The browser client only hosts the stock surfaces; the session decides
	// what they show. JP resolves no contract-1 banner of its own.
	const client = createConsentClient({
		mode: testing(),
		overrides: { country: 'JP' },
		ui: false,
	});
	client.start();
	await client.ready();
	const ui = mountConsentUI(client, {
		session: createSessionSurfaces(session),
	});
	return { client, kernel, scenario, session, ui };
};
