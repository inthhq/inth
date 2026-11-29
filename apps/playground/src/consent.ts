/**
 * The contract-2 wiring for one page load: a consent runtime whose
 * contract runs a session kernel over the mocked backend (or a bundled
 * manifest), with the runtime's script loader, iframe blocker and network
 * blocker reading its gates. Each selected service brings the demo
 * resources its catalogue entry lists, so the page shows what each gate
 * lets through. `App` hands the runtime to `InthProvider` and the session
 * to `ConsentSessionProvider`.
 */
import '@inth/react/translations/ar';
import '@inth/react/translations/de';
import '@inth/react/translations/es';
import '@inth/react/translations/fr';
import '@inth/react/translations/he';
import '@inth/react/translations/ja';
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
import type {
	ConsentSession,
	ConsentSessionOptions,
	KeyValueStore,
} from '@inth/sdk/session';

import { serviceInfo } from './model/catalogue';
import {
	artifactFor,
	manifestFor,
	normalizePlace,
	wordingMapFor,
} from './model/project';
import { ageInput, backendURLFor } from './scenarios';
import type { SandboxSettings } from './settings';
import { projectConfig } from './settings';

export interface Sandbox {
	settings: SandboxSettings;
	runtime: ConsentRuntime;
	kernel: ConsentKernel;
	session: ConsentSession;
	effects: EffectLog;
	/** Stops the runtime (and its session) and the page's demo listener. */
	dispose: () => void;
}

/** What the page's demo resources did, newest last. */
export interface EffectEntry {
	at: string;
	service: string;
	kind: 'script-loaded' | 'request-blocked' | 'request-sent';
	detail: string;
}

export interface EffectLog {
	entries: EffectEntry[];
	push: (entry: Omit<EffectEntry, 'at'>) => void;
	subscribe: (listener: () => void) => () => void;
}

const createEffectLog = function createEffectLog(): EffectLog {
	const listeners = new Set<() => void>();
	const log: EffectLog = {
		entries: [],
		push(entry) {
			log.entries = [
				...log.entries,
				{ ...entry, at: new Date().toISOString() },
			];
			for (const listener of listeners) {
				listener();
			}
		},
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
	return log;
};

/** Pure in-memory KeyValueStore for isolated gallery / matrix cells. */
const createMemoryStore = function createMemoryStore(): KeyValueStore {
	const data = new Map<string, string>();
	return {
		getItem: (key) => data.get(key) ?? null,
		key: (index) => [...data.keys()][index] ?? null,
		get length() {
			return data.size;
		},
		removeItem: (key) => {
			data.delete(key);
		},
		setItem: (key, value) => {
			data.set(key, value);
		},
	};
};

declare global {
	interface Window {
		__sandboxDemo?: { loaded: Record<string, string> };
	}
}

/** The demo network call a service's beacon resource makes. */
export const beaconPath = (service: string, operation?: string): string =>
	`/demo/beacon/${operation ? `${service}--${operation}` : service}.json`;

export const embedSrc = (service: string): string =>
	`/demo/embed.html?service=${encodeURIComponent(service)}`;

type TransportFetch = NonNullable<
	Parameters<typeof createV2Transport>[0]['fetch']
>;

const sessionOptions = function sessionOptions(
	settings: SandboxSettings,
	fetchImpl: TransportFetch
): Omit<ConsentSessionOptions, 'contract'> {
	const readGpc = () => settings.gpc;
	const age = ageInput(settings.age);
	const territory = normalizePlace(settings.place);
	const backendURL = backendURLFor(settings.scenario.id);

	if (settings.isolated) {
		const config = projectConfig(settings);
		return {
			age,
			cookie: null,
			indexedDB: null,
			language: settings.language,
			locks: null,
			policy: offlinePolicyFromManifest(
				manifestFor(artifactFor(config), config, [settings.place]),
				{ territory, wording: wordingMapFor(config) }
			),
			readGpc,
			storage: createMemoryStore(),
			storageEvents: null,
			writeV3Projection: false,
		};
	}

	if (settings.delivery === 'manifest') {
		return {
			age,
			language: settings.language,
			readGpc,
			transport: createManifestTransport({
				backendURL,
				fetch: fetchImpl,
				territory,
			}),
		};
	}
	if (settings.delivery === 'offline') {
		const config = projectConfig(settings);
		return {
			age,
			language: settings.language,
			policy: offlinePolicyFromManifest(
				manifestFor(artifactFor(config), config, [settings.place]),
				{ territory, wording: wordingMapFor(config) }
			),
			readGpc,
		};
	}
	return {
		age,
		language: settings.language,
		readGpc,
		transport: createV2Transport({ backendURL, fetch: fetchImpl }),
	};
};

/** `policyPacks()` with the page's transport, age and GPC, keeping the session it creates. */
const sandboxContract = function sandboxContract(
	settings: SandboxSettings,
	fetchImpl: TransportFetch,
	keep: (session: ConsentSession) => void
): RuntimeContract {
	return {
		contract: 2,
		createKernel: (config) =>
			createSessionKernel(
				{
					...config,
					initialPrivacySignals: { gpc: settings.gpc },
					session: sessionOptions(settings, fetchImpl),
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

type RuntimeOptions = NonNullable<Parameters<typeof createConsentRuntime>[0]>;
type BlockerRule = Exclude<
	RuntimeOptions['networkBlocker'],
	false | undefined
>['rules'][number];
type ScriptEntry = NonNullable<RuntimeOptions['scripts']>[number];

const resourcesOf = function resourcesOf(settings: SandboxSettings) {
	if (settings.isolated) {
		// Matrix/gallery cells don't need to execute demo vendor scripts
		return { rules: [] as BlockerRule[], scripts: [] as ScriptEntry[] };
	}
	const scripts: ScriptEntry[] = [];
	const rules: BlockerRule[] = [];
	for (const key of settings.keys) {
		const [id, op] = key.split('/') as [string, string | undefined];
		const info = serviceInfo(id);
		if (!info) {
			continue;
		}
		for (const resource of info.resources) {
			if (resource.kind === 'script' && !op) {
				scripts.push({
					id: `demo-${id}`,
					service: id,
					src: `/demo/vendor.js?service=${encodeURIComponent(id)}`,
				});
			}
			if (resource.kind === 'beacon' && resource.operation === op) {
				rules.push({
					category: info.entry.purpose,
					domain: window.location.hostname,
					operation: resource.operation,
					pathIncludes: beaconPath(id, resource.operation),
					service: id,
				});
			}
		}
	}
	return { rules, scripts };
};

export const startSandbox = async function startSandbox(
	settings: SandboxSettings,
	/** The backend's visitor, sent on every SDK call (see the mock backend) */
	visitor?: string
): Promise<Sandbox> {
	let created: ConsentSession | null = null;
	const effects = createEffectLog();
	window.__sandboxDemo = { loaded: {} };
	const onDemo = (event: Event) => {
		const service = (event as CustomEvent<string>).detail;
		effects.push({ detail: 'vendor tag ran', kind: 'script-loaded', service });
	};
	window.addEventListener('sandbox-demo', onDemo);
	// Every backend call of this session can be cut off when it is disposed.
	const requests = new AbortController();
	const fetchImpl: TransportFetch = (input, init) => {
		const headers = new Headers((init as RequestInit | undefined)?.headers);
		if (visitor !== undefined) {
			headers.set('x-sandbox-visitor', visitor);
		}
		return fetch(input as RequestInfo, {
			...(init as RequestInit),
			headers,
			signal: requests.signal,
		}) as ReturnType<TransportFetch>;
	};
	const { rules, scripts } = resourcesOf(settings);
	const runtime = createConsentRuntime({
		contract: sandboxContract(settings, fetchImpl, (session) => {
			created = session;
		}),
		networkBlocker: settings.isolated
			? false
			: {
					logBlockedRequests: false,
					onRequestBlocked: ({ method, rule, url }) => {
						effects.push({
							detail: `${method} ${new URL(url, window.location.href).pathname}`,
							kind: 'request-blocked',
							service: rule?.service ?? 'unknown',
						});
					},
					rules,
				},
		persistence: settings.isolated ? false : undefined,
		projectUrl: backendURLFor(settings.scenario.id),
		reloadOnConsentRevoked: false,
		scripts,
	});
	let started = false;
	const dispose = () => {
		window.removeEventListener('sandbox-demo', onDemo);
		if (!started) {
			requests.abort();
		}
		runtime.dispose();
	};
	runtime.start();
	let session: ConsentSession | null = null;
	try {
		let timer = 0;
		try {
			await Promise.race([
				runtime.kernel.commands.init(),
				new Promise((_resolve, reject) => {
					timer = window.setTimeout(
						() => reject(new Error('The policy did not load within 10 s')),
						10_000
					);
				}),
			]);
		} finally {
			window.clearTimeout(timer);
		}
		session = created as ConsentSession | null;
		if (!session) {
			throw new Error('The session kernel created no session');
		}
		if (session.status === 'failed') {
			throw new Error('The session could not load its policy');
		}
		started = true;
	} catch (error) {
		dispose();
		throw error;
	}
	return {
		dispose,
		effects,
		kernel: runtime.kernel,
		runtime,
		session,
		settings,
	};
};
