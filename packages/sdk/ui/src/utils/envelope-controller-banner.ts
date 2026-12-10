import { createFSM } from '@inth/sdk-core/runtime/fsm';

import type {
	BannerContext,
	BannerEvent,
	BannerShown,
	ControllerRuntime,
	ControllerSession,
	SurfaceCarrier,
	SurfaceView,
} from './envelope-controller-types';
import {
	carrierTargets,
	NOTICE_SLOTS,
	surfaceActions,
	surfaceLinks,
} from './envelope-surface';
import type {
	CarrierId,
	SurfaceControl,
	SurfaceEnvelope,
	SurfaceLabel,
	SurfaceText,
} from './envelope-surface';

const openBanner = ({
	event,
}: {
	event: { policy: string | undefined; shown: BannerShown };
}): { context: BannerContext; target: 'open' } => ({
	context: { by: undefined, policy: event.policy, shown: event.shown },
	target: 'open',
});

const resetBanner = ({
	event,
}: {
	event: { policy: string | undefined };
}): { context: BannerContext; target: 'unseen' } => ({
	context: { by: undefined, policy: event.policy, shown: null },
	target: 'unseen',
});

const endBanner = ({
	event,
}: {
	event: { policy: string | undefined; by?: 'answered' | 'dismissed' };
}): { context: BannerContext; target: 'done' } => ({
	context: { by: event.by, policy: event.policy, shown: null },
	target: 'done',
});

/**
 * The banner of one policy on this page load (§4.3): `unseen` until a first
 * layer is first due, `open` until answered, then `done`. Another policy's
 * banner starts `unseen` again. Only `open` shows something, and only
 * `done` says how it ended.
 */
export const bannerMachine = createFSM<
	BannerContext,
	BannerEvent,
	Record<'done' | 'open' | 'unseen', unknown>
>({
	context: { by: undefined, policy: undefined, shown: null },
	initial: 'unseen',
	states: {
		done: {
			on: {
				dismissed: { context: { by: 'dismissed' } },
				open: openBanner,
				reset: resetBanner,
			},
		},
		open: { on: { end: endBanner, open: openBanner, reset: resetBanner } },
		unseen: { on: { end: endBanner, open: openBanner, reset: resetBanner } },
	},
});

export const carriersOf = function carriersOf(
	session: ControllerSession,
	env: SurfaceEnvelope,
	text: SurfaceText,
	keep: (id: CarrierId) => boolean
): Partial<Record<CarrierId, SurfaceCarrier>> {
	const targets = carrierTargets(env, session.view?.policy.notices ?? []);
	const links = surfaceLinks(env);
	const unsent = (label: SurfaceLabel | null) => !label || label.code === true;
	const copy: Partial<Record<CarrierId, string | undefined>> = {
		firstLayer: unsent(text.slot(NOTICE_SLOTS.firstLayerBody))
			? NOTICE_SLOTS.firstLayerBody
			: undefined,
		noticeAtCollection:
			links.noticeAtCollection && unsent(text.labelOf(links.noticeAtCollection))
				? NOTICE_SLOTS.noticeAtCollection
				: undefined,
		settingsLink:
			links.settings && unsent(text.labelOf(links.settings))
				? NOTICE_SLOTS.settingsLink
				: undefined,
	};
	const out: Partial<Record<CarrierId, SurfaceCarrier>> = {};
	for (const [id, list] of Object.entries(targets) as [
		CarrierId,
		readonly string[],
	][]) {
		if (!keep(id)) {
			continue;
		}
		const objection = id.startsWith('objection:')
			? env.controls.find((c) => `objection:${c.id}` === id)
			: undefined;
		const missing =
			copy[id] ??
			(objection && unsent(text.labelOf(objection)) ? objection.id : undefined);
		out[id] = { missing: missing ? [missing] : [], targets: list };
	}
	return out;
};

export const placedPersistent = (
	session: ControllerSession,
	control: SurfaceControl
): boolean =>
	(control.rights ?? []).some((id) =>
		session.view?.policy.rights
			?.find((r) => r.id === id)
			?.placement.includes('persistent-link')
	);

export interface BannerLifecycle {
	readonly answered: (
		by: 'answered' | 'dismissed',
		policy: string | undefined
	) => void;
	readonly bannerPolicy: () => string | undefined;
	readonly moveBanner: (event: BannerEvent, answer?: boolean) => void;
	readonly reconcile: () => void;
	readonly snapshotBanner: (env: SurfaceEnvelope) => BannerShown;
}

const PERSISTENT_LINK_GRACE_MS = 150;

const FALLBACK_NOTICE_WARNING = 'fallback-notice-at-collection';

const isPersistentOnlyNotice = (
	session: ControllerSession,
	env: SurfaceEnvelope
): boolean => {
	if (env.firstLayer !== 'notice' || env.notices.length === 0) {
		return false;
	}
	// An explicit firstLayerFloor: 'notice' asks for a first-visit notice banner
	// even when a persistent Notice at Collection link is also mounted.
	if (session.view?.policy.settings?.firstLayerFloor === 'notice') {
		return false;
	}
	const notices = session.view?.policy.notices;
	if (!notices || notices.length === 0) {
		return false;
	}
	const byVersion = new Map(notices.map((n) => [n.version, n]));
	for (const version of env.notices) {
		const notice = byVersion.get(version);
		if (!notice || notice.placement !== 'persistent-link') {
			return false;
		}
	}
	return true;
};

export const createBannerLifecycle = function createBannerLifecycle(
	rt: ControllerRuntime,
	deps: {
		readonly cancelStep: (requestId: string) => void;
		readonly notify: () => void;
		readonly rebaseDraft: (env: SurfaceEnvelope | null) => void;
		readonly textNow: (onMissing?: (slot: string) => void) => SurfaceText;
		readonly viewOf: (env: SurfaceEnvelope, text: SurfaceText) => SurfaceView;
	}
): BannerLifecycle {
	const { session } = rt;
	let fallbackNoticeOpen = false;
	let cancelGrace: (() => void) | null = null;
	let gracePolicy: string | undefined;

	const stopGrace = (): void => {
		if (cancelGrace) {
			const stop = cancelGrace;
			cancelGrace = null;
			gracePolicy = undefined;
			rt.running.delete(stop);
			stop();
		}
	};

	const snapshotBanner = function snapshotBanner(
		env: SurfaceEnvelope
	): BannerShown {
		const text = deps.textNow();
		const links = surfaceLinks(env);
		return {
			body: text.uiOf(NOTICE_SLOTS.firstLayerBody),
			carriers: carriersOf(
				session,
				env,
				text,
				(id) => id === 'firstLayer' || id.startsWith('objection:')
			),
			close: links.close?.layer === 'first' ? links.close : undefined,
			footer: surfaceActions(env, 'first'),
			objections: links.objections.filter((c) => c.layer === 'first'),
			rights: links.rights.filter(
				(c) => c.layer === 'first' && !placedPersistent(session, c)
			),
			title: text.uiOf(NOTICE_SLOTS.firstLayerTitle),
			view: deps.viewOf(env, text),
		};
	};

	/**
	 * Moves the banner. Leaving `open` ends the prompt: it counts as an
	 * ended prompt, and a lift it asked for is no longer asked, confirmed or
	 * not, unless an answer ends it (`answered`), which leaves the question
	 * to whoever handles that answer. A local helper because the runner ends
	 * a state's scope on a context change too, and a banner shown again is
	 * no ended prompt.
	 */
	const moveBanner = function moveBanner(
		event: BannerEvent,
		answer = false
	): void {
		const wasOpen = rt.banner.matches('open');
		rt.banner.send(event);
		if (!wasOpen || rt.banner.matches('open')) {
			return;
		}
		rt.prompts += 1;
		if (!answer && rt.confirm && rt.confirmFrom === 'banner') {
			const { requestId } = rt.confirm;
			rt.confirm = null;
			rt.confirmFrom = undefined;
			// Core takes it back once the change that ended the banner is
			// over: a session notifying its subscribers is not re-entered.
			queueMicrotask(() => {
				// Unless another surface has asked for it since.
				if (!rt.disposed && rt.confirm?.requestId !== requestId) {
					deps.cancelStep(requestId);
				}
			});
		}
	};

	const bannerPolicy = (): string | undefined =>
		rt.banner.getSnapshot().context.policy;

	/**
	 * Follows a Close or Continue core accepted that this controller did not
	 * make (a host's own `session.dismiss`): it ends this policy's banner as
	 * the banner's own × does, and the switches staged before it are dropped
	 * (§3.4, §4.3). Core keeps the prompt ended for this page load, so a
	 * banner not opened yet stays closed.
	 */
	const followDismissal = function followDismissal(
		policy: string | undefined
	): void {
		const dismissal = session.dismissed ?? null;
		// One of the controller's own is followed by its own answer.
		if (rt.dismissing > 0 || dismissal === rt.seenDismissal) {
			return;
		}
		rt.seenDismissal = dismissal;
		if (dismissal === null || dismissal.policy !== policy) {
			return;
		}
		if (rt.banner.matches('done')) {
			rt.banner.send({ type: 'dismissed' });
			return;
		}
		if (rt.banner.matches('open')) {
			rt.draft.clear();
			rt.stagedAt.clear();
			rt.codeVendorDraft.clear();
			rt.codeVendorStagedAt.clear();
			rt.draftView = null;
			rt.staleNote = false;
		}
		moveBanner({ by: 'dismissed', policy, type: 'end' });
	};

	/**
	 * Follows a server `422 stale-view` rejection of a non-restrictive act:
	 * rebases as a locally refused press does, and opens a banner this
	 * controller ended with an answer (not a dismissal) while a first layer
	 * is still due.
	 */
	const followStaleRejections = function followStaleRejections(
		env: SurfaceEnvelope | null,
		policy: string | undefined
	): void {
		const count = session.staleRejections ?? 0;
		if (count <= rt.seenStaleRejections) {
			return;
		}
		rt.seenStaleRejections = count;
		if (rt.banner.matches('open')) {
			moveBanner(
				env === null || env.firstLayer === 'none'
					? { policy: bannerPolicy(), type: 'end' }
					: { policy: bannerPolicy(), shown: snapshotBanner(env), type: 'open' }
			);
		} else if (
			rt.banner.matches('done') &&
			rt.banner.getSnapshot().context.by === 'answered' &&
			env !== null &&
			env.firstLayer !== 'none'
		) {
			moveBanner({ policy, shown: snapshotBanner(env), type: 'open' });
		}
		deps.rebaseDraft(env);
		rt.staleNote = true;
	};

	/**
	 * Follows the session: opens the banner the first time a first layer is
	 * due, once per page and policy, and ends it as the session says. Runs
	 * when the session changes and when an action resumes, never on a
	 * read, so a banner ends the same whether a surface read in between.
	 */
	const reconcile = function reconcile(): void {
		const before = rt.banner.getSnapshot();
		const asked = rt.confirm;
		const env = session.envelope;
		const policy = session.view?.policy.hash;
		if (bannerPolicy() !== policy) {
			// Another policy's banner is another prompt: a lift the old one
			// asked for is not asked on the new, answered yet or not.
			stopGrace();
			fallbackNoticeOpen = false;
			moveBanner({ policy, type: 'reset' });
		}
		followDismissal(policy);
		followStaleRejections(env, policy);
		if (env === null || env.firstLayer === 'none') {
			stopGrace();
			if (fallbackNoticeOpen && rt.banner.matches('open')) {
				fallbackNoticeOpen = false;
				moveBanner({ policy, type: 'end' });
			}
		} else if (
			rt.banner.matches('unseen') &&
			// Not yet: the session is still asking the server what this
			// visitor chose. An open banner is never taken from under a
			// visitor, so one opened now would stay up when the answer is
			// that nothing is owed.
			session.awaitingFirstState !== true
		) {
			if (isPersistentOnlyNotice(session, env)) {
				// Give a mounted persistent link (such as <PrivacyChoicesLink /> in
				// the footer) a brief grace window to report conspicuous render
				// before opening the fail-closed fallback notice banner.
				if (cancelGrace === null || gracePolicy !== policy) {
					stopGrace();
					gracePolicy = policy;
					const armTimer = () => {
						const stop = rt.adapter.schedule(() => {
							if (cancelGrace === stop) {
								cancelGrace = null;
								gracePolicy = undefined;
							}
							rt.running.delete(stop);
							if (
								rt.disposed ||
								!rt.banner.matches('unseen') ||
								session.awaitingFirstState === true
							) {
								return;
							}
							const current = session.envelope;
							const currentPolicy = session.view?.policy.hash;
							if (
								current === null ||
								current.firstLayer === 'none' ||
								currentPolicy !== policy
							) {
								return;
							}
							fallbackNoticeOpen = isPersistentOnlyNotice(session, current);
							moveBanner({
								policy: currentPolicy,
								shown: snapshotBanner(session.firstDueEnvelope ?? current),
								type: 'open',
							});
							if (
								fallbackNoticeOpen &&
								current.controls.some(
									(c) => c.kind === 'notice-at-collection-link'
								) &&
								!rt.reported.has(FALLBACK_NOTICE_WARNING)
							) {
								rt.reported.add(FALLBACK_NOTICE_WARNING);
								console.warn(
									'@inth/sdk: Showing a fallback Notice at Collection banner because <PrivacyChoicesLink /> (or <NoticeAtCollectionLink />) is not rendered on this page. Mount <PrivacyChoicesLink /> in your site footer to deliver Notice at Collection without a banner.'
								);
							}
							deps.notify();
						}, PERSISTENT_LINK_GRACE_MS);
						cancelGrace = stop;
						rt.running.add(stop);
					};
					if (
						typeof document !== 'undefined' &&
						document.visibilityState === 'hidden'
					) {
						const onVisible = () => {
							if (document.visibilityState === 'hidden') {
								return;
							}
							stopGrace();
							if (!rt.disposed && rt.banner.matches('unseen')) {
								gracePolicy = policy;
								armTimer();
							}
						};
						document.addEventListener('visibilitychange', onVisible);
						const stopWait = () => {
							document.removeEventListener('visibilitychange', onVisible);
						};
						cancelGrace = stopWait;
						rt.running.add(stopWait);
					} else {
						armTimer();
					}
				}
			} else {
				stopGrace();
				fallbackNoticeOpen = false;
				moveBanner({
					policy,
					shown: snapshotBanner(session.firstDueEnvelope ?? env),
					type: 'open',
				});
			}
		}
		// The next read builds the state again.
		if (rt.banner.getSnapshot() !== before || rt.confirm !== asked) {
			rt.local += 1;
		}
	};

	/**
	 * Ends the banner for an answer core took under `policy`, the policy
	 * when the act was made. Core checks the view as it takes an act, then
	 * stores it before it answers: an answer that lands once another policy
	 * arrived is not the new banner's, which the visitor has yet to see.
	 */
	const answered = function answered(
		by: 'answered' | 'dismissed',
		policy: string | undefined
	): void {
		if (policy !== session.view?.policy.hash) {
			return;
		}
		if (!rt.banner.matches('done')) {
			// An answer ends the prompt even before its banner opened.
			if (rt.banner.matches('unseen')) {
				rt.prompts += 1;
			}
			moveBanner({ by, policy, type: 'end' }, true);
			deps.notify();
		} else if (by === 'dismissed') {
			rt.banner.send({ type: 'dismissed' });
		}
	};

	return {
		answered,
		bannerPolicy,
		moveBanner,
		reconcile,
		snapshotBanner,
	};
};
