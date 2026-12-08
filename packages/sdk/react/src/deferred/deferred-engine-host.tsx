'use client';

/**
 * The engine side of a deferred root, loaded on demand: the real
 * `InthProvider`, which builds and starts the policies session runtime,
 * and a publisher that hands its kernel to the root's stand-in.
 *
 * @packageDocumentation
 * @internal
 */

import { declareScripts, forgetOwnedVendors } from '@inth/sdk/engine';
import type { ConsentKernel, ConsentSnapshot } from '@inth/sdk/engine';
import { wakeKernelSession } from '@inth/sdk/iab-support';
import { canonicalChoicePurposes, firstPaintPayload } from '@inth/sdk/session';
import type { FirstPaint, FirstPaintPayload } from '@inth/sdk/session';
import { clearPendingSessionTap } from '@inth/sdk/surface-actions/instant-commit';
import {
	claimPlainScripts,
	releasePlainScripts,
	startPlainScripts,
} from '@inth/sdk/surface-actions/plain-scripts';
import type { ReactNode } from 'react';
import { useContext, useEffect, useMemo, useRef } from 'react';

import {
	KernelContext,
	ProviderServicesContext,
	StreamedPrefetchContext,
} from '../context';
import { useSessionSurface } from '../context/session-surface-context';
import type { SessionSurface } from '../context/session-surface-context';
import { useBrowserLayoutEffect } from '../hooks/use-browser-layout-effect';
import { useIsHydrated } from '../hooks/use-is-hydrated';
import { useTheme } from '../hooks/use-theme';
import { holdScriptLoader } from '../module-hooks/script-loader-hold';
import { InthProvider } from '../provider';
import type {
	InthProviderOptions,
	OwnedRuntimeProviderProps,
} from '../provider';
import { buildFirstPaintSurface } from '../session/first-paint-surface';
import { ConsentRequiredLinks } from '../session/required-links';
import { useUIConfig } from '../use-ui-config';
import type { DeferredEngine } from './create-deferred-kernel';
import type { DeferredCommitted } from './deferred-committed.model';
import type { DeferredModules } from './deferred-registry.model';
import { DeferredSessionContext } from './deferred-session-context';
import type {
	DeferredSession,
	SessionTapRecord,
} from './deferred-session-context';
import { visitorHasActed, watchForInput } from './visitor-input';

// An `import()` in the engine's chunk, of a module of its own: the
// bundler then leaves out of the loader's chunks every module the engine
// already brought, which the first-load chunk's import
// (`loadDeferredScriptLoader`) copies.
const modules: DeferredModules = {
	declareScripts(kernel, scripts) {
		const source = Symbol('held-script-loader');
		declareScripts(kernel, scripts, source);
		return () => forgetOwnedVendors(kernel, source);
	},
	holdScriptLoader(kernel, read) {
		return holdScriptLoader(kernel, modules, read);
	},
	loadScriptLoader: () => import('./engine-script-loader'),
	releasePlainScripts,
	startPlainScripts(scripts, snapshot, owned) {
		startPlainScripts(scripts, snapshot, undefined);
		claimPlainScripts(scripts, owned);
	},
};

type Permissions = DeferredCommitted['permissions'];

const samePermissions = (left: Permissions, right: Permissions): boolean =>
	Object.keys({ ...left, ...right }).every(
		(category) =>
			left[category as keyof Permissions] ===
			right[category as keyof Permissions]
	);

type CommittedParts = Pick<InthProviderOptions, 'callbacks' | 'scripts'>;

const committedOptions = function committedOptions(
	options: CommittedParts,
	committed: DeferredCommitted
): CommittedParts {
	const { callbacks } = options;
	const onPermissionsChanged = callbacks?.onPermissionsChanged;
	let heard = committed.permissions;
	return {
		callbacks: onPermissionsChanged
			? {
					...callbacks,
					onPermissionsChanged: (event) => {
						const next = event.snapshot.effectivePermissions;
						if (samePermissions(next, heard)) {
							return;
						}
						const previous = heard;
						heard = next;
						onPermissionsChanged({ ...event, previous });
					},
				}
			: callbacks,
		scripts: committed.ownsScripts ? undefined : options.scripts,
	};
};

/** Attach anyway when the policy is still pending after this long. */
const PENDING_ATTACH_MS = 5000;

const NOOP_SET_ACTIVE_UI = (): void => undefined;

const normalizeFirstPaint = (
	value: FirstPaint | FirstPaintPayload | undefined
): FirstPaintPayload | undefined => {
	if (!value) {
		return undefined;
	}
	return 'gates' in value && 'init' in value ? firstPaintPayload(value) : value;
};

const AttachedRequiredLinks = (): ReactNode => {
	const deferredSession = useContext(DeferredSessionContext);
	const hydrated = useIsHydrated();
	const liveSurface =
		useSessionSurface() ?? deferredSession?.getSurface?.() ?? null;
	const surface = hydrated
		? liveSurface
		: (deferredSession?.getFirstPaintSurface?.() ?? liveSurface);
	return surface ? <ConsentRequiredLinks surface={surface} /> : null;
};

/**
 * Whether the engine's kernel can take over from the stand-in: its policy
 * is no longer pending, and, when the stand-in already reports the policy
 * the server matched (`firstPaintBootSnapshot`), its session has settled
 * too, so the page's `resolution` never goes back to unconfigured.
 */
const canTakeOver = (
	snapshot: ConsentSnapshot,
	standIn: ConsentSnapshot | undefined,
	surface: SessionSurface | null
): boolean =>
	!snapshot.policyPending &&
	(snapshot.contract !== 2 ||
		snapshot.externalPermissions !== undefined ||
		snapshot.firstLayer === 'none' ||
		surface !== null) &&
	(standIn?.resolution.status !== 'matched' ||
		snapshot.resolution.status === 'matched' ||
		(snapshot.session !== null &&
			snapshot.session !== undefined &&
			snapshot.session.status !== 'pending'));

/** Whether the session has answered its first `/init`, or failed to. */
const sessionSettled = (snapshot: ConsentSnapshot): boolean =>
	snapshot.session !== null &&
	snapshot.session !== undefined &&
	snapshot.session.status !== 'pending';

/** Resolves once `kernel`'s session settled, or after `PENDING_ATTACH_MS`. */
const whenSessionSettles = (kernel: ConsentKernel): Promise<void> =>
	new Promise((resolve) => {
		if (sessionSettled(kernel.getSnapshot())) {
			resolve();
			return;
		}
		const wait: {
			off?: () => void;
			timer?: ReturnType<typeof setTimeout>;
		} = {};
		const done = () => {
			wait.off?.();
			clearTimeout(wait.timer);
			resolve();
		};
		wait.off = kernel.subscribe((snapshot) => {
			if (sessionSettled(snapshot)) {
				done();
			}
		});
		wait.timer = setTimeout(done, PENDING_ATTACH_MS);
	});

/** A session tap being recorded, by the engine kernel recording it. */
const recording = new WeakMap<ConsentKernel, Promise<void>>();

/** Resolves once `done()` holds, checked each frame, or after `ms`. */
const until = (done: () => boolean, ms: number): Promise<boolean> =>
	new Promise((resolve) => {
		const deadline = Date.now() + ms;
		const check = () => {
			if (done()) {
				resolve(true);
			} else if (Date.now() > deadline) {
				resolve(false);
			} else {
				setTimeout(check, 16);
			}
		};
		check();
	});

/** Whether `snapshot` records the visitor's choice. */
const chose = (snapshot: ConsentSnapshot): boolean =>
	snapshot.explicitChoice !== null || snapshot.firstLayer !== 'choice';

/**
 * Records a first-layer accept or reject the root applied before the
 * engine (`applySessionTap`), once the session is ready and owes that
 * choice under the same policy: through the session's own banner, as the
 * stock banner replays an early tap (`replayTap`), so the banner the
 * session opened ends with it, at the tap's time. A choice this browser
 * already stored wins, and nothing is recorded. Without a live banner the
 * kernel records it. The engine then takes over, so the page reads what
 * the session holds; a save the session refused shows the banner again
 * with its gates closed.
 *
 * A session that failed to start, or has not settled after
 * `PENDING_ATTACH_MS`, records nothing, and the tap stays kept for the
 * next page.
 */
const liveChoicePurposesOf = (snapshot: ConsentSnapshot): readonly string[] =>
	snapshot.session?.choicePurposes ??
	canonicalChoicePurposes(snapshot.consentCategories, snapshot.scriptRegistry);

const samePurposeScope = (
	left: readonly string[] | undefined,
	right: readonly string[]
): boolean =>
	left === undefined ||
	(left.length === right.length &&
		left.every((value, index) => value === right[index]));

const recordTap = async (
	kernel: ConsentKernel,
	tap: SessionTapRecord,
	surface: () => SessionSurface | null
): Promise<void> => {
	void wakeKernelSession(kernel);
	await whenSessionSettles(kernel);
	const snapshot = kernel.getSnapshot();
	if (snapshot.session?.status !== 'ready') {
		return;
	}
	if (
		snapshot.session.policy === tap.policy &&
		!chose(snapshot) &&
		samePurposeScope(tap.choicePurposes, liveChoicePurposesOf(snapshot))
	) {
		const action = tap.choice === 'all' ? 'accept' : 'reject';
		const replayed = await until(() => {
			const live = surface();
			const shown = live?.controller.getState().banner;
			return (
				chose(kernel.getSnapshot()) ||
				(shown !== null &&
					shown !== undefined &&
					live?.controller.replayTap(
						{
							action,
							at: tap.actionAt,
							prompt: shown.view.envelope.hash,
						},
						live.host
					) === true)
			);
		}, PENDING_ATTACH_MS);
		if (replayed) {
			await until(() => chose(kernel.getSnapshot()), PENDING_ATTACH_MS);
		} else {
			try {
				await kernel.commands.save(tap.choice, {
					actionAt: tap.actionAt,
					uiSource: tap.uiSource,
				});
			} catch {
				// The engine's snapshot says what was kept.
			}
		}
	}
	clearPendingSessionTap();
};

const takePendingTapRecording = (
	kernel: ConsentKernel,
	deferredSession: DeferredSession | null,
	surface: () => SessionSurface | null
): Promise<void> | undefined => {
	const tap = deferredSession?.takeTap?.();
	if (tap && !recording.has(kernel)) {
		recording.set(kernel, recordTap(kernel, tap, surface));
	}
	return recording.get(kernel);
};

const Publisher = ({
	attach,
	committed,
	firstPaint,
}: {
	attach: (engine: DeferredEngine) => void;
	committed?: DeferredCommitted;
	firstPaint?: FirstPaint | FirstPaintPayload;
}): null => {
	const kernel = useContext(KernelContext);
	const services = useContext(ProviderServicesContext);
	const streamed = useContext(StreamedPrefetchContext);
	const deferredSession = useContext(DeferredSessionContext);
	const surface = useSessionSurface();
	// Read when a tap made before the engine is recorded through it.
	const liveSurface = useRef(surface);
	useBrowserLayoutEffect(() => {
		liveSurface.current = surface;
	}, [surface]);
	const { theme: resolvedTheme } = useTheme();
	const { components: resolvedComponents } = useUIConfig();
	const setSurface = deferredSession?.setSurface;
	const firstPaintSurface = useMemo(() => {
		const resolved = normalizeFirstPaint(firstPaint);
		if (!resolved?.surface) {
			return null;
		}
		return buildFirstPaintSurface(
			resolved.surface,
			resolved,
			NOOP_SET_ACTIVE_UI
		);
	}, [firstPaint]);
	// Once the visitor has acted, each change reaches the shell in the commit
	// that made it: a passive effect would set the shell's state at default
	// priority, and a switch the visitor pressed would show its new state
	// only on the next frame. Before that, and for the first hand-off,
	// changes wait for passive effects, so the commits that load the page
	// do not also render the shell and stay separate tasks.
	const handedOff = useRef(false);
	const inLayout = useRef(false);
	const onSurfaceReadyRef = useRef<(() => void) | null>(null);
	useBrowserLayoutEffect(() => {
		inLayout.current = handedOff.current && visitorHasActed();
		if (inLayout.current) {
			setSurface?.(
				surface,
				resolvedTheme,
				AttachedRequiredLinks,
				firstPaintSurface,
				resolvedComponents
			);
			onSurfaceReadyRef.current?.();
		}
	}, [
		firstPaintSurface,
		resolvedComponents,
		resolvedTheme,
		setSurface,
		surface,
	]);
	useEffect(watchForInput, []);
	// The right a `PrivacyChoicesLink` was pressed for before the engine
	// loaded, pressed on the first surface with an envelope, however long
	// `/init` takes. A first-paint surface keeps the press until the live
	// session takes over; a live surface still starting has no right to
	// press yet.
	useEffect(() => {
		if (!surface?.envelope) {
			return;
		}
		const right = deferredSession?.takeRightPress?.();
		if (right !== undefined) {
			surface.persistent.actions.pressRight(right, surface.host);
		}
	}, [deferredSession, surface]);
	useEffect(() => {
		if (!inLayout.current) {
			handedOff.current = true;
			setSurface?.(
				surface,
				resolvedTheme,
				AttachedRequiredLinks,
				firstPaintSurface,
				resolvedComponents
			);
			onSurfaceReadyRef.current?.();
		}
	}, [
		firstPaintSurface,
		resolvedComponents,
		resolvedTheme,
		setSurface,
		surface,
	]);
	useEffect(() => {
		if (!(kernel && services)) {
			return;
		}
		let live = true;
		const publish = () => {
			if (live) {
				attach({ kernel, modules, services, streamed });
			}
		};
		const publishAfterTap = (): boolean => {
			const recorded = takePendingTapRecording(
				kernel,
				deferredSession,
				() => liveSurface.current
			);
			if (!recorded) {
				return false;
			}
			// oxlint-disable-next-line promise/prefer-await-to-then -- Publishes once the tap is recorded.
			void recorded.then(publish);
			return true;
		};
		if (committed) {
			(kernel as { replaySaves?: () => void }).replaySaves?.();
		}
		// A tap the root applied before the engine is recorded first, so the
		// page never reads the engine's snapshot from before it.
		if (publishAfterTap()) {
			return () => {
				live = false;
			};
		}
		// Read before the engine attaches: the stand-in's own snapshot.
		const standIn = deferredSession?.handle.attached()
			? undefined
			: deferredSession?.handle.kernel.getSnapshot();
		if (canTakeOver(kernel.getSnapshot(), standIn, liveSurface.current)) {
			publish();
			return;
		}
		const wait = {
			done: false,
			off: (): void => undefined,
			timer: undefined as ReturnType<typeof setTimeout> | undefined,
			yieldTimer: undefined as ReturnType<typeof setTimeout> | undefined,
		};
		const stop = () => {
			wait.done = true;
			wait.off();
			onSurfaceReadyRef.current = null;
			clearTimeout(wait.timer);
			clearTimeout(wait.yieldTimer);
		};
		const finish = () => {
			if (!wait.done) {
				stop();
				if (!publishAfterTap()) {
					publish();
				}
			}
		};
		const checkTakeOver = (snapshot: ConsentSnapshot) => {
			if (canTakeOver(snapshot, standIn, liveSurface.current)) {
				// When the stand-in already serves the matched server snapshot and the
				// visitor has not interacted, yield a macrotask so session startup and
				// React hand-off stay separate tasks.
				if (standIn?.resolution.status === 'matched' && !visitorHasActed()) {
					wait.off();
					onSurfaceReadyRef.current = null;
					wait.yieldTimer ??= setTimeout(finish, 0);
				} else {
					finish();
				}
			}
		};
		onSurfaceReadyRef.current = () => checkTakeOver(kernel.getSnapshot());
		wait.off = kernel.subscribe(checkTakeOver);
		wait.timer = setTimeout(finish, PENDING_ATTACH_MS);
		return () => {
			live = false;
			stop();
		};
	}, [attach, committed, deferredSession, kernel, services, streamed]);
	return null;
};

/** @internal */
export interface DeferredEngineHostProps {
	options: InthProviderOptions;
	attach: (engine: DeferredEngine) => void;
	committed?: DeferredCommitted;
	children?: ReactNode;
}

/**
 * Builds the policies session runtime for a deferred root and attaches its kernel.
 *
 * @internal
 */
export const DeferredEngineHost = ({
	attach,
	children,
	committed,
	options,
}: DeferredEngineHostProps) => {
	const { callbacks, scripts } = options;
	const parts = useMemo(
		() =>
			committed
				? committedOptions({ callbacks, scripts }, committed)
				: undefined,
		[callbacks, committed, scripts]
	);
	const effective = parts ? { ...options, ...parts } : options;
	return (
		<InthProvider options={effective as OwnedRuntimeProviderProps['options']}>
			<Publisher
				attach={attach}
				committed={committed}
				firstPaint={options.firstPaint}
			/>
			{children}
		</InthProvider>
	);
};
