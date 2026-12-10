/**
 * The persistent "Notice at Collection" link for the page's footer (such as
 * California's CCPA notice). Mounts the `noticeAtCollection` carrier so
 * seeing the link delivers the notice without a blocking banner.
 *
 * @packageDocumentation
 */

import type { ConsentSession } from '@inth/sdk-core/session';
import {
	bindControl,
	createDomAdapter,
} from '@inth/sdk-ui/utils/envelope-binding';
import type { BindingSession } from '@inth/sdk-ui/utils/envelope-binding';
import {
	carrierTargets,
	createSurfaceText,
	resolveSafeNoticeHref,
} from '@inth/sdk-ui/utils/envelope-surface';
import type {
	SurfaceControl,
	SurfaceLabel,
	SurfaceNotice,
} from '@inth/sdk-ui/utils/envelope-surface';
import { getTextDirection } from '@inth/sdk-ui/utils/text-direction';

import type { ConsentClient } from '../consent-client.model';
import { sessionOf } from './mount-client-session-ui';

/** Options for {@link createNoticeAtCollectionLink}. */
export interface NoticeAtCollectionLinkOptions {
	/** Class names for the link. */
	className?: string;
	/** Optional URL override; defaults to the session's resolved notice URL. */
	href?: string;
}

/** A mounted "Notice at Collection" link. */
export interface NoticeAtCollectionLinkHandle {
	/** The anchor element. Place it in the page, for example in the footer. */
	readonly element: HTMLAnchorElement;
	/** Stop following the client and release bindings and observers. */
	destroy: () => void;
}

/** Sets `element`'s text, wrapping foreign-language text with `lang` and `dir`. @internal */
export const setControlLabelText = function setControlLabelText(
	element: HTMLElement,
	label: SurfaceLabel | null,
	surfaceLanguage: string
): void {
	if (!label) {
		element.textContent = '';
		return;
	}
	if (label.lang === surfaceLanguage) {
		element.textContent = label.text;
		return;
	}
	const span = document.createElement('span');
	span.lang = label.lang;
	span.dir = getTextDirection(label.lang);
	span.textContent = label.text;
	element.replaceChildren(span);
};

/** Resolves the notice-at-collection link's href from the session's or client's legal links. @internal */
export const resolveNoticeAtCollectionHref = (
	session: ConsentSession,
	controlId: string,
	fallbackPrivacyPolicyHref?: string
): string => {
	const legal = session.view?.legalLinks ?? {};
	return resolveSafeNoticeHref(
		legal[controlId],
		legal.privacyPolicy,
		fallbackPrivacyPolicyHref
	);
};

/**
 * Manages render-check binding and visibility-driven carrier delivery for one
 * `noticeAtCollection` anchor element against a live `ConsentSession`.
 *
 * @internal
 */
export interface NoticeAtCollectionCarrierController {
	sync: (
		session: ConsentSession | null,
		control: SurfaceControl | undefined,
		hasLabel: boolean
	) => void;
	destroy: () => void;
}

export const createNoticeAtCollectionCarrier =
	function createNoticeAtCollectionCarrier(
		element: HTMLElement
	): NoticeAtCollectionCarrierController {
		const adapter = createDomAdapter();
		const delivered = new WeakMap<ConsentSession, Set<string>>();
		let boundSession: ConsentSession | null = null;
		let boundId: string | null = null;
		let unbind: (() => void) | null = null;
		let armedKey: string | null = null;
		let stopObserve: (() => void) | null = null;

		const deliveredFor = (session: ConsentSession): Set<string> => {
			let set = delivered.get(session);
			if (!set) {
				set = new Set();
				delivered.set(session, set);
			}
			return set;
		};

		const targetsOf = (session: ConsentSession): readonly string[] => {
			const env = session.envelope;
			if (!env) {
				return [];
			}
			const notices = (session.view?.policy.notices ??
				[]) as readonly SurfaceNotice[];
			return carrierTargets(env, notices).noticeAtCollection ?? [];
		};

		const stopBinding = (): void => {
			unbind?.();
			unbind = null;
			boundSession = null;
			boundId = null;
		};

		const stopObserving = (): void => {
			stopObserve?.();
			stopObserve = null;
			armedKey = null;
		};

		return {
			destroy() {
				stopObserving();
				stopBinding();
			},
			sync(session, control, hasLabel) {
				if (!(session && control)) {
					stopObserving();
					stopBinding();
					return;
				}
				if (boundSession !== session || boundId !== control.id) {
					stopBinding();
					boundSession = session;
					boundId = control.id;
					unbind = bindControl(
						session as unknown as BindingSession,
						control.id,
						element
					);
				}
				if (!hasLabel || !element.isConnected) {
					stopObserving();
					return;
				}
				const seen = deliveredFor(session);
				const owed = targetsOf(session).filter((target) => !seen.has(target));
				const key = owed.length > 0 ? owed.join('\n') : null;
				if (key === armedKey && (key === null || stopObserve !== null)) {
					return;
				}
				stopObserving();
				if (key === null) {
					return;
				}
				armedKey = key;
				const observe = adapter.observeRendered ?? adapter.observeVisible;
				stopObserve = observe(element, () => {
					stopObserve = null;
					armedKey = null;
					const still = targetsOf(session);
					for (const target of owed) {
						if (still.includes(target) && !seen.has(target)) {
							seen.add(target);
							session.markDelivered(target);
						}
					}
				});
			},
		};
	};

/**
 * A "Notice at Collection" link for the page's footer. Hidden when the active
 * policy does not ask for a Notice at Collection. Mounts the
 * `noticeAtCollection` carrier so seeing the link delivers the notice.
 */
export const createNoticeAtCollectionLink =
	function createNoticeAtCollectionLink(
		client: ConsentClient,
		options: NoticeAtCollectionLinkOptions = {}
	): NoticeAtCollectionLinkHandle {
		const element = document.createElement('a');
		element.hidden = true;
		element.setAttribute('data-inth-carrier', 'noticeAtCollection');
		if (options.className) {
			element.className = options.className;
		}
		const carrier = createNoticeAtCollectionCarrier(element);
		let activeControlId: string | null = null;
		let placement: MutationObserver | null = null;
		const stopWaiting = (): void => {
			placement?.disconnect();
			placement = null;
		};

		element.addEventListener('click', (event) => {
			const session = sessionOf(client.kernel);
			if (event.defaultPrevented || !(session && activeControlId)) {
				return;
			}
			void session.press(activeControlId, { source: 'widget' });
		});

		const render = function render(): void {
			const snapshot = client.getSnapshot();
			const session = sessionOf(client.kernel);
			const control =
				!snapshot.policyPending &&
				snapshot.externalPermissions === undefined &&
				session?.envelope
					? session.envelope.controls.find(
							(item) => item.kind === 'notice-at-collection-link'
						)
					: undefined;
			if (!(session && control)) {
				activeControlId = null;
				stopWaiting();
				carrier.sync(null, undefined, false);
				element.hidden = true;
				element.removeAttribute('data-testid');
				element.removeAttribute('data-inth-control');
				element.textContent = '';
				return;
			}
			activeControlId = control.id;
			const text = createSurfaceText({
				language: session.view?.wording?.language ?? 'en',
				slotText: (slot) => session.slotText(slot),
			});
			const label = text.persistentLinkLabelOf(control);
			element.hidden = false;
			element.setAttribute('data-inth-control', control.id);
			element.setAttribute('data-testid', `consent-control-${control.id}`);
			element.setAttribute(
				'href',
				resolveSafeNoticeHref(
					options.href,
					resolveNoticeAtCollectionHref(
						session,
						control.id,
						client.options.legalLinks?.privacyPolicy?.href
					)
				)
			);
			setControlLabelText(element, label, text.language);
			const hasLabel = label !== null && label.text !== '';
			carrier.sync(session, control, hasLabel);
			if (!element.isConnected && typeof MutationObserver !== 'undefined') {
				placement ??= new MutationObserver(() => {
					if (element.isConnected) {
						stopWaiting();
						render();
					}
				});
				placement.observe(document, { childList: true, subtree: true });
			} else if (element.isConnected) {
				stopWaiting();
			}
		};

		render();
		const unsubscribe = client.subscribe(render);
		return {
			destroy() {
				unsubscribe();
				stopWaiting();
				carrier.destroy();
			},
			element,
		};
	};
