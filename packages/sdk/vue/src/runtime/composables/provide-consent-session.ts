import { importChunk } from '@inth/sdk/runtime/import-chunk';
import { createSurfaceController } from '@inth/sdk/ui/utils/envelope-controller';
import type {
	SurfaceController,
	SurfaceHost,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import {
	computed,
	getCurrentInstance,
	h,
	onBeforeUnmount,
	onMounted,
	provide,
	render,
	shallowRef,
	toValue,
	watch,
} from 'vue';
import type { MaybeRefOrGetter, Ref } from 'vue';

import { createVueSurfaceAdapter } from '../session-adapter';
import { SessionRequiredLinks, sessionParts } from '../session-parts';
import type { SessionSurface, VueConsentSession } from '../session-surface';
import {
	symbolSessionPromptPending,
	symbolSessionSurface,
} from '../utils/consent-symbols.model';
import type { RuntimeConsentConfig } from '../vue-consent-kernel-context.model';
import { useConsentConfig } from './config';
import { useConsentActiveUI } from './use-consent-active-ui';
import { useConsentKernel } from './use-consent-kernel';
import { useResolvedPresentation } from './use-experiment';

const NO_HOST: SurfaceHost = {
	closeSettings: () => undefined,
	openSettings: () => undefined,
};

/**
 * Loads the session parts' stylesheet (`../session-sheet`) once a session
 * is provided, so a contract-1 page never downloads it.
 */
const loadSessionSheet = async function loadSessionSheet(): Promise<void> {
	try {
		await importChunk(
			() => import('../session-sheet'),
			(module) => module.sessionSheet
		);
	} catch {
		// Unstyled links beat none; the next page load fetches it again.
	}
};

/**
 * Renders the stock components below it from a contract-2 session's
 * envelope (impl/sdk.md §4.2), and mounts the links the envelope requires
 * on every page whatever else the page renders. The behaviour is the
 * shared `createSurfaceController`; this exposes its state to Vue with
 * actions bound to the view each state rendered. The first paint uses the
 * controller's fixed width on server and client; the viewport applies once
 * mounted. Call it in a component inside the app that installed the
 * `inth` plugin.
 *
 * @param source - A started session from `createConsentSession({ contract: 2, … })`,
 * or a ref to one that may still be `null`.
 * @example
 * ```ts
 * const session = shallowRef(null);
 * provideConsentSession(session);
 * onMounted(async () => {
 *   const created = createConsentSession({ contract: 2, backendURL });
 *   await created.start();
 *   session.value = created;
 * });
 * ```
 */
export const provideConsentSession = function provideConsentSession(
	source: MaybeRefOrGetter<VueConsentSession | null | undefined>
): Readonly<Ref<SessionSurface | null>> {
	const activeUI = useConsentActiveUI();
	const config = useConsentConfig();
	// The host's prompt presentation, read only for `blockUntilChoice`; a
	// stock banner's own prop replaces it.
	const presentation = useResolvedPresentation();
	const instance = getCurrentInstance();
	// The parts' stylesheet loads with the session, never with a contract-1
	// page: see `../session-sheet`.
	if (typeof document !== 'undefined') {
		void loadSessionSheet();
	}
	const host: SurfaceHost = {
		closeSettings: () => {
			activeUI.value = null;
		},
		openSettings: () => {
			activeUI.value = 'dialog';
		},
	};
	const current = shallowRef<{
		controller: SurfaceController;
		session: VueConsentSession;
	} | null>(null);
	const state = shallowRef<SurfaceState | null>(null);
	let isMounted = false;
	let unsubscribe: (() => void) | undefined;

	// Subscribing reads the viewport, so it waits for the first paint.
	const subscribe = function subscribe(): void {
		const active = current.value;
		if (!(isMounted && active) || unsubscribe) {
			return;
		}
		const { controller } = active;
		unsubscribe = controller.subscribe(() => {
			state.value = controller.getState();
		});
		state.value = controller.getState();
	};

	watch(
		() => toValue(source),
		(session, _previous, onCleanup) => {
			if (!session) {
				current.value = null;
				state.value = null;
				return;
			}
			// The envelope decides the container and edge style; the host
			// may only ask the prompt to block until a choice.
			const blockUntilChoice = presentation.value?.prompt?.blockUntilChoice;
			const controller = createSurfaceController(session, {
				adapter: createVueSurfaceAdapter(),
				presentation:
					blockUntilChoice === undefined ? undefined : { blockUntilChoice },
			});
			current.value = { controller, session };
			state.value = controller.getState();
			subscribe();
			onCleanup(() => {
				unsubscribe?.();
				unsubscribe = undefined;
				controller.dispose();
			});
		},
		{ immediate: true }
	);

	// Opening settings loads the wording formatter (§2.5); leaving them by
	// any way but Save drops the draft (§3.4: nothing is recorded).
	watch(
		[activeUI, () => current.value?.controller],
		([next, controller], [previous]) => {
			if (next === 'dialog') {
				controller?.settingsOpened();
			} else if (previous === 'dialog') {
				controller?.closeSettings(NO_HOST);
			}
		}
	);

	// The kernel's surface follows the envelope's banner: open while a first
	// layer waits for an answer, none once it is answered. The prompt's
	// in-place options and Escape run on the kernel's surface session, which
	// only expands a banner the kernel shows; a contract-1 rule (an opt-out
	// region's, say) must not decide that. It follows from mount, so a press
	// as soon as the banner shows already expands, and again whenever the
	// kernel settles its own surface (its rule resolving after mount).
	const kernel = useConsentKernel();
	let stopFollowing: (() => void) | undefined;
	const followBanner = function followBanner(): void {
		stopFollowing?.();
		stopFollowing = watch(
			[
				() => current.value !== null,
				() => (state.value?.banner ?? null) !== null,
			],
			([active, bannerOpen], _previous, onCleanup) => {
				if (!active) {
					return;
				}
				const follow = () => {
					const shown = kernel.getSnapshot().activeUI ?? 'none';
					if (bannerOpen && shown === 'none') {
						activeUI.value = 'banner';
					} else if (!bannerOpen && shown === 'banner') {
						activeUI.value = null;
					}
				};
				follow();
				onCleanup(kernel.subscribe(follow));
			},
			{ flush: 'sync', immediate: true }
		);
	};

	const surface = computed<SessionSurface | null>(() => {
		const active = current.value;
		const snapshot = state.value;
		if (!(active && snapshot)) {
			return null;
		}
		return {
			...snapshot,
			controller: active.controller,
			host,
			openSettings: host.openSettings,
			parts: sessionParts,
			session: active.session,
		};
	});

	provide(symbolSessionSurface, surface);
	const promptPending = shallowRef(false);
	provide(symbolSessionPromptPending, promptPending);

	let region: HTMLElement | undefined;
	let stopPlacing: (() => void) | undefined;
	onMounted(() => {
		isMounted = true;
		subscribe();
		followBanner();
		const element = document.createElement('div');
		region = element;
		const links = h(SessionRequiredLinks, {
			nonce: (config.value as RuntimeConsentConfig).nonce,
			surface,
		});
		links.appContext = instance?.appContext ?? null;
		render(links, element);
		// After a prompt the banner owes and before the trigger, as React
		// reads: a container whose chunk is still on its way goes first.
		stopPlacing = watch(
			promptPending,
			(pending) => {
				if (!pending) {
					stopPlacing?.();
					document.body.append(element);
				}
			},
			{ flush: 'sync', immediate: true }
		);
		if (element.isConnected) {
			stopPlacing();
		}
	});
	onBeforeUnmount(() => {
		stopFollowing?.();
		stopPlacing?.();
		if (region) {
			render(null, region);
			region.remove();
		}
	});
	return surface;
};
