/**
 * Handover between a server-rendered `NuxtFirstPaint` surface and a live
 * `ConsentSession` whose creation was deferred on clean first paint
 * (`deferOnCleanFirstPaint: true`).
 *
 * Mirrors React's `ConsentSessionProvider`:
 * - First-layer `accept` / `reject` taps (through `actions.acted`,
 *   `actions.press`, `useConsentSave`, `useControl`, or `controller.replayTap`)
 *   apply synchronously through `commitDeferredFirstPaintTap` and wake the live
 *   session in the background to persist the record and outbox command, holding
 *   controller attachment until that recording finishes so the banner never
 *   flashes back open.
 * - `customize` opens settings immediately and wakes the live session.
 * - Category toggles and `session.save({ draft })` stage locally while waking
 *   the session and drain onto the live controller ahead of queued actions.
 *
 * @packageDocumentation
 * @internal
 */

import type { ConsentKernel } from '@inth/sdk/engine';
import {
	commitDeferredFirstPaintTap,
	getKernelSession,
	wakeKernelSession,
} from '@inth/sdk/session';
import type {
	SurfaceBoundActions,
	SurfaceController,
	SurfaceHost,
	SurfacePressResult,
	SurfaceRowView,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import type { SurfaceAction } from '@inth/sdk/ui/utils/envelope-surface';
import { computed, shallowRef } from 'vue';
import type { ComputedRef, Ref } from 'vue';

import type { SessionParts } from './session-parts';
import type { SessionSurface, VueConsentSession } from './session-surface';

type EarlyTapStage = 'recording' | 'recorded' | null;

type PendingOp =
	| {
			readonly kind: 'act';
			readonly action: SurfaceAction | 'close';
			readonly host: SurfaceHost;
			readonly resolve: (ok: boolean) => void;
	  }
	| {
			readonly kind: 'press';
			readonly control: string;
			readonly options: { value?: boolean; right?: string } | undefined;
			readonly resolve: (result: SurfacePressResult) => void;
	  }
	| {
			readonly kind: 'toggle';
			readonly control: string;
			readonly value: boolean;
	  };

const applyDraftToRows = (
	rows: readonly SurfaceRowView[],
	draft: ReadonlyMap<string, boolean>
): readonly SurfaceRowView[] => {
	if (draft.size === 0) {
		return rows;
	}
	return rows.map((row) => {
		const nextChecked = draft.get(row.id) ?? row.checked;
		const nextChildren = applyDraftToRows(row.children, draft);
		if (nextChecked === row.checked && nextChildren === row.children) {
			return row;
		}
		return {
			...row,
			checked: nextChecked,
			children: nextChildren,
		};
	});
};

const afterSessionStarted = async (
	kernel: ConsentKernel,
	done: () => void
): Promise<void> => {
	try {
		await wakeKernelSession(kernel);
	} catch {
		// A session that cannot start records nothing: the banner asks again.
	}
	done();
};

const REPLAYABLE_ACTIONS: Readonly<
	Record<string, 'accept' | 'customize' | 'dismiss' | 'reject' | undefined>
> = {
	accept: 'accept',
	customize: 'customize',
	dismiss: 'dismiss',
	reject: 'reject',
};

const CONTROL_KIND_TO_ACTION: Readonly<
	Record<string, SurfaceAction | undefined>
> = {
	'accept-all': 'accept',
	acknowledge: 'dismiss',
	'reject-all': 'reject',
	save: 'save',
	'settings-link': 'customize',
};

/** @internal */
export interface DeferredFirstPaintHandover {
	/** Reactive first-paint surface with wake-on-interaction and staged draft. */
	readonly surface: ComputedRef<SessionSurface | null>;
	/** Whether a committed deferred tap is currently waiting for session recording. */
	readonly isRecording: () => boolean;
	/** Holds a waking session until the committed deferred tap finishes recording. */
	readonly holdSession: (session: VueConsentSession) => void;
	/** Drains staged draft toggles and queued actions onto the newly attached live controller. */
	readonly drainOnto: (controller: SurfaceController) => void;
	/** Clears queued handover state and prevents late session attachment after teardown. */
	readonly dispose: () => void;
}

/**
 * Wraps `firstPaintProjected` + `firstPaintInert` so interactions on a clean
 * deferred first paint either commit synchronously (`accept` / `reject`) or
 * stage locally and replay onto the live controller once `wakeKernelSession`
 * attaches it.
 *
 * @internal
 */
export const createDeferredFirstPaintHandover =
	// oxlint-disable-next-line max-lines-per-function -- Single cohesive state machine for deferred first-paint handover.
	function createDeferredFirstPaintHandover(input: {
		firstPaintInert: {
			readonly controller: SurfaceController;
			readonly session: VueConsentSession;
		} | null;
		firstPaintProjected: SurfaceState | null;
		getActiveController: () => SurfaceController | null;
		host: SurfaceHost;
		kernel: ConsentKernel;
		onAttachLive: (session: VueConsentSession) => void;
		parts: SessionParts;
	}): DeferredFirstPaintHandover {
		const {
			firstPaintInert,
			firstPaintProjected,
			getActiveController,
			host,
			kernel,
			onAttachLive,
			parts,
		} = input;

		const earlyTap: Ref<EarlyTapStage> = shallowRef(null);
		const stagedDraft = shallowRef<ReadonlyMap<string, boolean>>(new Map());
		const pendingOps: PendingOp[] = [];
		let pendingLiveSession: VueConsentSession | null = null;
		let draining = false;
		let disposed = false;

		const queueToggle = (control: string, value: boolean): void => {
			const live = getActiveController();
			if (!draining && pendingOps.length === 0 && live?.getState().envelope) {
				live.getState().actions.toggle(control, value);
				return;
			}
			const next = new Map(stagedDraft.value);
			next.set(control, value);
			stagedDraft.value = next;
			pendingOps.push({ control, kind: 'toggle', value });
			void wakeKernelSession(kernel);
		};

		const queueAct = (
			action: SurfaceAction | 'close',
			targetHost: SurfaceHost,
			actionAt?: number
		): Promise<boolean> => {
			if (action === 'customize') {
				targetHost.openSettings();
				void wakeKernelSession(kernel);
				return Promise.resolve(true);
			}
			const live = getActiveController()?.getState();
			if (!draining && pendingOps.length === 0 && live?.envelope) {
				const liveActions = live.banner?.actions ?? live.actions;
				return action === 'close'
					? liveActions.closed()
					: liveActions.acted(action, targetHost);
			}
			if (action === 'accept' || action === 'reject') {
				const previousStage = earlyTap.value;
				earlyTap.value = 'recording';
				if (commitDeferredFirstPaintTap(kernel, action, actionAt)) {
					void afterSessionStarted(kernel, () => {
						earlyTap.value = 'recorded';
						const waiting =
							pendingLiveSession ??
							(getKernelSession(kernel) as unknown as VueConsentSession | null);
						pendingLiveSession = null;
						if (!disposed && waiting) {
							onAttachLive(waiting);
						}
					});
					return Promise.resolve(true);
				}
				earlyTap.value = previousStage;
			}
			void wakeKernelSession(kernel);
			return new Promise<boolean>((resolve) => {
				pendingOps.push({ action, host: targetHost, kind: 'act', resolve });
			});
		};

		const queuePress = async (
			control: string,
			options?: { value?: boolean; right?: string }
		): Promise<SurfacePressResult> => {
			const live = getActiveController()?.getState();
			if (!draining && pendingOps.length === 0 && live?.envelope) {
				const liveActions = live.banner?.actions ?? live.actions;
				return liveActions.press(control, options);
			}
			const match = firstPaintProjected?.envelope?.controls.find(
				(item) => item.id === control
			);
			const mapped = match ? CONTROL_KIND_TO_ACTION[match.kind] : undefined;
			if (mapped) {
				const ok = await queueAct(mapped, host);
				return ok ? { ok: true } : { ok: false, reason: 'first-paint' };
			}
			if (match?.kind === 'close') {
				const ok = await queueAct('close', host);
				return ok ? { ok: true } : { ok: false, reason: 'first-paint' };
			}
			if (typeof options?.value === 'boolean') {
				const next = new Map(stagedDraft.value);
				next.set(control, options.value);
				stagedDraft.value = next;
			}
			void wakeKernelSession(kernel);
			return new Promise<SurfacePressResult>((resolve) => {
				pendingOps.push({ control, kind: 'press', options, resolve });
			});
		};

		const wrapActions = (base: SurfaceBoundActions): SurfaceBoundActions => {
			const wrapped: SurfaceBoundActions = {
				...base,
				act: (action, targetHost) => {
					void queueAct(action, targetHost);
				},
				acted: (action, targetHost) => queueAct(action, targetHost),
				as: (source) => wrapActions(base.as(source)),
				close: () => {
					void queueAct('close', host);
				},
				closed: () => queueAct('close', host),
				press: (control, options) => queuePress(control, options),
				toggle: (control, value) => queueToggle(control, value),
			};
			return wrapped;
		};

		const wrappedSession: VueConsentSession | null = firstPaintInert
			? {
					...firstPaintInert.session,
					press: (control, options) =>
						queuePress(
							control,
							options
								? { right: options.right, value: options.value }
								: undefined
						),
					save: async (saveInput) => {
						const live = getKernelSession(
							kernel
						) as unknown as VueConsentSession | null;
						if (live && getActiveController()?.getState().envelope) {
							return live.save(saveInput);
						}
						if (saveInput?.draft) {
							const next = new Map(stagedDraft.value);
							for (const [id, value] of saveInput.draft) {
								next.set(id, value);
								pendingOps.push({ control: id, kind: 'toggle', value });
							}
							stagedDraft.value = next;
						}
						const ok = await queueAct('save', host);
						return ok ? { ok: true } : { ok: false, reason: 'first-paint' };
					},
				}
			: null;

		const wrappedController = firstPaintInert
			? ({
					...firstPaintInert.controller,
					getState: () => {
						const current = firstPaintInert.controller.getState();
						return earlyTap.value === 'recording'
							? { ...current, banner: null }
							: current;
					},
					replayTap: (
						tap: { action: string; at: number; prompt: string | null },
						targetHost: SurfaceHost
					): boolean => {
						const shown = firstPaintProjected?.banner;
						const policyHash = shown?.view.policy;
						if (
							!shown ||
							(tap.prompt !== shown.view.envelope.hash &&
								!(policyHash && tap.prompt === policyHash))
						) {
							return false;
						}
						if (tap.action === 'close') {
							if (!shown.close) {
								return false;
							}
							void queueAct('close', targetHost, tap.at);
							return true;
						}
						const action = REPLAYABLE_ACTIONS[tap.action];
						if (action === undefined) {
							return false;
						}
						void queueAct(action, targetHost, tap.at);
						return true;
					},
				} as SurfaceController)
			: null;

		const surface = computed<SessionSurface | null>(() => {
			if (
				!firstPaintProjected ||
				!wrappedSession ||
				!wrappedController ||
				earlyTap.value === 'recorded'
			) {
				return null;
			}
			const draft = stagedDraft.value;
			const actions = wrapActions(firstPaintProjected.actions);
			const banner =
				earlyTap.value === 'recording' || !firstPaintProjected.banner
					? null
					: {
							...firstPaintProjected.banner,
							actions: wrapActions(firstPaintProjected.banner.actions),
						};
			return {
				...firstPaintProjected,
				actions,
				banner,
				canSave: firstPaintProjected.canSave || draft.size > 0,
				controller: wrappedController,
				dirty: firstPaintProjected.dirty || draft.size > 0,
				host,
				openSettings: host.openSettings,
				parts,
				rowViews: applyDraftToRows(firstPaintProjected.rowViews, draft),
				session: wrappedSession,
			};
		});

		const drainNext = async (controller: SurfaceController): Promise<void> => {
			if (disposed || pendingOps.length === 0) {
				draining = false;
				return;
			}
			const op = pendingOps.shift();
			if (!op) {
				draining = false;
				return;
			}
			const state = controller.getState();
			const liveActions = state.banner?.actions ?? state.actions;
			if (op.kind === 'toggle') {
				state.actions.toggle(op.control, op.value);
				await drainNext(controller);
				return;
			}
			try {
				if (op.kind === 'press') {
					op.resolve(await liveActions.press(op.control, op.options));
				} else {
					const ok =
						op.action === 'close'
							? await liveActions.closed()
							: await liveActions.acted(op.action, op.host);
					op.resolve(ok);
				}
			} finally {
				await drainNext(controller);
			}
		};

		return {
			dispose() {
				disposed = true;
				pendingLiveSession = null;
				stagedDraft.value = new Map();
				for (const op of pendingOps.splice(0)) {
					if (op.kind === 'press') {
						op.resolve({ ok: false, reason: 'disposed' });
					} else if (op.kind === 'act') {
						op.resolve(false);
					}
				}
			},
			drainOnto(controller: SurfaceController) {
				if (draining || disposed || pendingOps.length === 0) {
					return;
				}
				if (!controller.getState().envelope) {
					return;
				}
				draining = true;
				stagedDraft.value = new Map();
				void drainNext(controller);
			},
			holdSession(session: VueConsentSession) {
				if (disposed) {
					return;
				}
				pendingLiveSession = session;
			},
			isRecording: () => earlyTap.value === 'recording',
			surface,
		};
	};
