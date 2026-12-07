/**
 * Every setting change swaps the session in place: the page keeps its
 * document, stops the running SDK runtime, configures the mock backend for
 * the new setup and starts a new session, then renders it over the old one.
 * Nothing reloads, so the page does not flash between policies. A change of
 * scenario (or "start over") is a new visitor; a vendor, place, age, GPC or
 * pack change keeps the visitor, so the backend applies it as a policy
 * update over their saved choices.
 */
import { startSandbox } from './consent';
import type { Sandbox } from './consent';
import { presentationOf } from './layout';
import { backendURLFor } from './scenarios';
import type { ConfigureRequest, SandboxSettings } from './settings';
import { readSettings, settingsSearch } from './settings';

/**
 * Clears everything the session stored in this browser: record, outbox,
 * cookie and epoch. Runs before a session starts, after the previous one
 * stopped, so nothing holds the storage open.
 */
export const forgetBrowser = async function forgetBrowser(): Promise<void> {
	localStorage.clear();
	sessionStorage.clear();
	for (const cookie of document.cookie.split(';')) {
		const name = cookie.split('=')[0]?.trim();
		if (name) {
			document.cookie = `${name}=; Max-Age=0; path=/`;
		}
	}
	const databases = (await indexedDB.databases?.()) ?? [];
	await Promise.all(
		databases.map(
			({ name }) =>
				new Promise<void>((resolve) => {
					if (!name) {
						resolve();
						return;
					}
					const request = indexedDB.deleteDatabase(name);
					request.onsuccess = () => resolve();
					request.onerror = () => resolve();
					request.onblocked = () => resolve();
				})
		)
	);
};

/** Configures the backend for this setup and starts its one session. */
const boot = async function boot(
	settings: SandboxSettings,
	newVisitor: boolean
): Promise<Sandbox> {
	if (settings.isolated) {
		const sandbox = await startSandbox(settings);
		Object.assign(window, { __sandbox: sandbox });
		return sandbox;
	}
	if (newVisitor) {
		await forgetBrowser();
	}
	// Which visitor the backend serves now; offline there is no backend.
	let visitor: string | undefined;
	// The backend compiles the same vendor list before the session asks for
	// its policy. A changed list for the same visitor is a policy update.
	if (settings.delivery !== 'offline') {
		const request: ConfigureRequest = {
			iab: settings.iab,
			keys: settings.keys,
			// A browser with nothing stored is a new visitor to the backend too.
			newVisitor: newVisitor || localStorage.length === 0,
			place: settings.place,
			presentation: presentationOf(settings.layout),
			ukNoticeFloor: settings.ukNoticeFloor,
		};
		const response = await fetch(
			`${backendURLFor(settings.scenario.id)}/_sandbox/configure`,
			{
				body: JSON.stringify(request),
				headers: { 'content-type': 'application/json' },
				method: 'POST',
				// A hung backend becomes an error the page can show
				signal: AbortSignal.timeout(10_000),
			}
		);
		if (!response.ok) {
			throw new Error(
				`The mock backend refused this setup (HTTP ${response.status})`
			);
		}
		({ visitor } = (await response.json()) as { visitor: string });
	}
	const sandbox = await startSandbox(settings, visitor);
	// For poking at from the devtools console: `__sandbox.session.gate({ service: 'hotjar' })`.
	Object.assign(window, { __sandbox: sandbox });
	return sandbox;
};

/** One setup to swap in, and what to do once it is (or cannot be) on screen. */
interface SwapRequest {
	settings: SandboxSettings;
	newVisitor: boolean;
	/** Runs only if this request's session is the one that ends up showing. */
	onCommit?: (sandbox: Sandbox) => void;
	/** Runs if this request's session could not start. */
	onError?: (error: unknown) => void;
}

interface Live {
	sandbox: Sandbox | null;
	/** The scenario of the newest request, for Back and Forward. */
	scenarioId: string;
	render: (sandbox: Sandbox, generation: number) => void;
	renderError: (error: unknown) => void;
	generation: number;
	running: boolean;
	/** The newest request while a swap runs: older ones are skipped. */
	next: SwapRequest | null;
	/** Settles when the queue is empty again. */
	idle: Promise<void>;
}

let live: Live | null = null;

/** What the showcase posts to swap its preview to another setup. */
export interface LoadMessage {
	type: 'sandbox:load';
	/** The preview's next query string, `?frame=1&…`. */
	search: string;
	/** Whether to keep the current visitor (for policy update testing). */
	keepVisitor?: boolean;
}

/** Asks the preview to open its choices/preferences view in place. */
export interface ReopenMessage {
	type: 'sandbox:reopen';
}

/** Switches the preview's light/dark scheme in place without rebooting the session. */
export interface SchemeMessage {
	type: 'sandbox:scheme';
	scheme: 'light' | 'dark';
}

export type HostMessage = LoadMessage | ReopenMessage | SchemeMessage;

/**
 * What the preview posts back: that it listens for setups (once per page
 * load, before its first session), or that a run's session is on screen
 * (or failed).
 */
export interface ReadyMessage {
	type: 'sandbox:listening' | 'sandbox:ready' | 'sandbox:error';
	/** The run the preview is loading or showing. */
	run: string;
}

/**
 * Makes everything on the page unusable while a runtime is swapped: the
 * page and whatever the SDK puts straight into `<body>` (its floating
 * trigger, a banner or a dialog), including parts it re-portals during the
 * swap. Returns the undo.
 */
const freeze = function freeze(): () => void {
	document.body.setAttribute('inert', '');
	return () => document.body.removeAttribute('inert');
};

const swap = async function swap(
	state: Live,
	request: SwapRequest
): Promise<void> {
	// The old page stays on screen but cannot be used: its runtime, and
	// with it the network blocker, stops here.
	const thaw = freeze();
	state.sandbox?.dispose();
	state.sandbox = null;
	Reflect.deleteProperty(window, '__sandbox');
	try {
		const sandbox = await boot(request.settings, request.newVisitor);
		if (state.next) {
			// A newer setup arrived while this one booted: it goes next, and
			// this one never shows.
			sandbox.dispose();
			Reflect.deleteProperty(window, '__sandbox');
			return;
		}
		state.sandbox = sandbox;
		state.generation += 1;
		state.render(sandbox, state.generation);
		request.onCommit?.(sandbox);
	} catch (error) {
		if (!state.next) {
			state.renderError(error);
			request.onError?.(error);
		}
		throw error;
	} finally {
		thaw();
	}
};

const drainQueue = async function drainQueue(state: Live): Promise<void> {
	const request = state.next;
	if (!request) {
		return;
	}
	state.next = null;
	// A failed setup leaves the queue usable for the next one.
	await swap(state, request).catch(() => undefined);
	await drainQueue(state);
};

/** Runs queued swaps one at a time, newest request only, until none is left. */
const pump = async function pump(state: Live): Promise<void> {
	if (state.running) {
		return;
	}
	state.running = true;
	try {
		await drainQueue(state);
	} finally {
		state.running = false;
	}
};

/**
 * Asks for a session for `settings`. Requests made while a swap runs are
 * coalesced: only the newest runs next, and only its `onCommit` fires.
 */
export const switchTo = async function switchTo(
	request: SwapRequest
): Promise<void> {
	const state = live;
	if (!state) {
		return;
	}
	const skipped = state.next;
	state.scenarioId = request.settings.scenario.id;
	state.next = {
		...request,
		newVisitor: request.newVisitor || (skipped?.newVisitor ?? false),
	};
	if (!state.running) {
		state.idle = pump(state);
	}
	await state.idle;
};

/**
 * Starts the page's first session and keeps it, so later changes swap it in
 * place. `render` draws the page for a session; `generation` changes with
 * each one, for a React `key` that remounts the SDK's components.
 * `history` handles Back and Forward (the developer view, not the frame).
 */
export const startLive = async function startLive(options: {
	settings: SandboxSettings;
	newVisitor: boolean;
	render: Live['render'];
	renderError: Live['renderError'];
	history: boolean;
	onCommit?: SwapRequest['onCommit'];
	onError?: SwapRequest['onError'];
}): Promise<void> {
	const state: Live = {
		generation: 0,
		idle: Promise.resolve(),
		next: {
			newVisitor: options.newVisitor,
			onCommit: options.onCommit,
			onError: options.onError,
			settings: options.settings,
		},
		render: options.render,
		renderError: options.renderError,
		running: false,
		sandbox: null,
		scenarioId: options.settings.scenario.id,
	};
	live = state;
	state.idle = pump(state);
	if (options.history) {
		window.addEventListener('popstate', () => {
			const next = readSettings(window.location.search);
			// Back across a scenario change is that scenario's new visitor.
			const crossed = next.scenario.id !== state.scenarioId;
			void switchTo({ newVisitor: crossed, settings: next });
		});
	}
	await state.idle;
};

export const go = async function go(
	next: SandboxSettings,
	options: { newVisitor?: boolean } = {}
): Promise<void> {
	window.history.pushState(null, '', settingsSearch(next));
	await switchTo({ newVisitor: options.newVisitor ?? false, settings: next });
};
