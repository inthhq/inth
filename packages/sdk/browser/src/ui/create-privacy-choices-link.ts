/**
 * The persistent "Your Privacy Choices" link for the page's footer.
 *
 * @packageDocumentation
 */

import type { ConsentSession } from '@inth/sdk-core/session';
import { bindControl } from '@inth/sdk-ui/utils/envelope-binding';
import type { BindingSession } from '@inth/sdk-ui/utils/envelope-binding';
import { placedPersistent } from '@inth/sdk-ui/utils/envelope-controller-banner';
import {
	createSurfaceText,
	rightExercised,
} from '@inth/sdk-ui/utils/envelope-surface';
import type { SurfaceControl } from '@inth/sdk-ui/utils/envelope-surface';
import {
	CPPA_OPT_OUT_ICON,
	OPT_OUT_ICON_KIND,
} from '@inth/sdk-ui/utils/opt-out-icon';
import { PRIVACY_CHOICES_ICON } from '@inth/sdk-ui/utils/privacy-choices-icon';

import type { ConsentClient } from '../consent-client.model';
import { classes } from '../generated/styles';
import { PRIVACY_CHOICES_ATTRIBUTE } from '../page-actions.model';
import {
	createNoticeAtCollectionCarrier,
	resolveNoticeAtCollectionHref,
	setControlLabelText,
} from './create-notice-at-collection-link';
import { createOptOutIcon } from './create-opt-out-icon';
import { createPrivacyChoicesIcon } from './create-privacy-choices-icon';
import { sessionOf } from './mount-client-session-ui';
import type { ClientSessionUIHandle } from './mount-client-session-ui';

/** The opt-out icon's height in the link, in CSS pixels. */
const OPT_OUT_ICON_HEIGHT = 14;

/** The choicemark's size in the link, in CSS pixels, as React's. */
const CHOICEMARK_ICON_SIZE = 18;

/** Options for {@link createPrivacyChoicesLink}. */
export interface PrivacyChoicesLinkOptions {
	/** Class names for the button. */
	className?: string;
	/** Leave the link's icon unsized and unclassed, for fully custom CSS. */
	noStyle?: boolean;
}

/** A mounted "Your Privacy Choices" link. */
export interface PrivacyChoicesLinkHandle<
	ElementType extends HTMLElement = HTMLButtonElement,
> {
	/** The interactive element placed in the page, for example in the footer. */
	readonly element: ElementType;
	/**
	 * Stop following the client. The element stays where it was placed; the
	 * status after it is removed.
	 */
	destroy: () => void;
}

/**
 * Presses `control` on the session as the persistent link presses it, for
 * a client without the stock UI (`ui: false`). A link offering several
 * rights asks which one in the settings, so it presses nothing.
 */
const pressOnSession = function pressOnSession(
	client: ConsentClient,
	control: string
): boolean {
	const session = sessionOf(client.kernel);
	const entry = session?.envelope?.controls.find((c) => c.id === control);
	if (!session || !entry || (entry.rights?.length ?? 0) > 1) {
		return false;
	}
	void (async () => {
		try {
			await session.press(control, { source: 'widget' });
		} catch {
			// The session reports a failed press; the link shows no status.
		}
	})();
	return true;
};

/**
 * Bind an existing element (such as `<a href="#inth-preferences" data-inth-privacy-choices>`)
 * so its label, icon, click action, and exercised status follow the active policy.
 */
export const bindPrivacyChoicesLink = function bindPrivacyChoicesLink<
	ElementType extends HTMLElement,
>(
	client: ConsentClient,
	element: ElementType,
	options: PrivacyChoicesLinkOptions = {}
): PrivacyChoicesLinkHandle<ElementType> {
	if (!element.hasAttribute('data-testid')) {
		element.setAttribute('data-testid', 'privacy-choices-link');
	}
	if (options.className) {
		element.className = options.className;
	}
	const noStyle =
		options.noStyle === true || element.hasAttribute('data-inth-no-style');
	const status = document.createElement('output');
	status.setAttribute('data-testid', 'privacy-choices-link-status');
	const noticeLink = document.createElement('a');
	noticeLink.setAttribute('data-inth-carrier', 'noticeAtCollection');
	if (options.className) {
		noticeLink.className = options.className;
	}
	const noticeCarrier = createNoticeAtCollectionCarrier(noticeLink);
	const signalOutput = document.createElement('output');
	signalOutput.setAttribute('data-testid', 'consent-control-signal-status');
	let signalBoundSession: ConsentSession | null = null;
	let signalBoundId: string | null = null;
	let unbindSignal: (() => void) | null = null;
	const stopSignalBinding = (): void => {
		unbindSignal?.();
		unbindSignal = null;
		signalBoundSession = null;
		signalBoundId = null;
	};
	/** Whether the right's status should show after the element. */
	let showStatus = false;
	/** Active Notice at Collection control, when the policy asks for one. */
	let activeNotice: {
		control: SurfaceControl;
		hasLabel: boolean;
		session: ConsentSession;
	} | null = null;
	/** Whether the signal-status line should show after the link. */
	let showSignal = false;
	/** Waits for the page to place the element, so siblings can follow it. */
	let placement: MutationObserver | null = null;
	const stopWaiting = function stopWaiting(): void {
		placement?.disconnect();
		placement = null;
	};
	// The button is often created before the page places it, as on a
	// returning visit whose right is already exercised. `after()` does
	// nothing without a parent, so wait for one.
	const placeSiblings = function placeSiblings(): void {
		const needsParent = showStatus || activeNotice !== null || showSignal;
		if (!showStatus) {
			status.remove();
		}
		if (activeNotice === null) {
			noticeLink.remove();
			noticeCarrier.sync(null, undefined, false);
		}
		if (!showSignal) {
			signalOutput.remove();
		}
		if (!needsParent) {
			stopWaiting();
			return;
		}
		if (element.parentNode) {
			let anchor: ChildNode = element;
			if (showStatus) {
				if (status.previousSibling !== anchor) {
					anchor.after(status);
				}
				anchor = status;
			}
			if (activeNotice !== null) {
				if (noticeLink.previousSibling !== anchor) {
					anchor.after(noticeLink);
				}
				anchor = noticeLink;
				noticeCarrier.sync(
					activeNotice.session,
					activeNotice.control,
					activeNotice.hasLabel
				);
			}
			if (showSignal && signalOutput.previousSibling !== anchor) {
				anchor.after(signalOutput);
			}
			if (
				element.isConnected &&
				(activeNotice === null || noticeLink.isConnected)
			) {
				stopWaiting();
				return;
			}
		}
		if (placement === null && typeof MutationObserver !== 'undefined') {
			placement = new MutationObserver(placeSiblings);
			placement.observe(document, { childList: true, subtree: true });
		}
	};
	noticeLink.addEventListener('click', (event) => {
		if (event.defaultPrevented || activeNotice === null) {
			return;
		}
		void activeNotice.session.press(activeNotice.control.id, {
			source: 'widget',
		});
	});
	/** The right link whose title the element shows, which a click presses. */
	let pressedRight: string | null = null;
	const onClick = (event: MouseEvent): void => {
		event.preventDefault();
		const ui = client.ui as ClientSessionUIHandle | null;
		if (
			pressedRight &&
			(ui?.pressPersistentRight
				? ui.pressPersistentRight(pressedRight)
				: pressOnSession(client, pressedRight))
		) {
			return;
		}
		client.openDialog();
	};
	element.addEventListener('click', onClick);

	let rendered: string | null = null;
	const hideLink = (): void => {
		pressedRight = null;
		if (rendered !== '') {
			rendered = '';
			element.hidden = true;
			element.replaceChildren();
			element.removeAttribute('data-inth-rights');
			element.removeAttribute('data-opt-out-variant');
		}
	};
	// oxlint-disable-next-line complexity, max-statements -- Straightforward state-to-DOM projection.
	const render = function render(): void {
		const snapshot = client.getSnapshot();
		const session = sessionOf(client.kernel);
		if (
			snapshot.policyPending ||
			snapshot.externalPermissions !== undefined ||
			!session?.envelope
		) {
			showStatus = false;
			activeNotice = null;
			showSignal = false;
			stopSignalBinding();
			placeSiblings();
			hideLink();
			return;
		}
		const rightLinks = session.envelope.controls.filter(
			(control) => control.kind === 'right-link'
		);
		const rights = rightLinks
			.flatMap((control) => control.rights ?? [])
			.join(' ');
		const marked = rightLinks.find(
			(control) => control.icon === OPT_OUT_ICON_KIND
		);
		// The marked right, else the only persistent right, else the only
		// right: the rule the framework packages use.
		const persistentRightLinks = rightLinks.filter((control) =>
			placedPersistent(session, control)
		);
		let primaryRight = marked;
		if (primaryRight === undefined) {
			if (persistentRightLinks.length === 1) {
				[primaryRight] = persistentRightLinks;
			} else if (persistentRightLinks.length === 0 && rightLinks.length === 1) {
				[primaryRight] = rightLinks;
			}
		}
		const hasIcon = marked !== undefined;
		const hasOptOut = rightLinks.length > 0;
		const text = createSurfaceText({
			language: session.view?.wording?.language ?? 'en',
			slotText: (slot) => session.slotText(slot),
		});
		const rightLabel = primaryRight
			? text.persistentLinkLabel(primaryRight)
			: '';
		pressedRight = rightLabel && primaryRight ? primaryRight.id : null;
		const label =
			rightLabel ||
			text.ui(hasOptOut ? 'link.privacy-choices' : 'settingsLink.label');
		showStatus = Boolean(
			primaryRight && pressedRight && rightExercised(primaryRight)
		);
		if (showStatus) {
			status.textContent = ` ${text.slot('status.exercised')?.text ?? ''}`;
		}
		const nacControl = session.envelope.controls.find(
			(control) => control.kind === 'notice-at-collection-link'
		);
		if (nacControl) {
			const nacLabel = text.persistentLinkLabelOf(nacControl);
			noticeLink.setAttribute('data-inth-control', nacControl.id);
			noticeLink.setAttribute(
				'data-testid',
				`consent-control-${nacControl.id}`
			);
			noticeLink.setAttribute(
				'href',
				resolveNoticeAtCollectionHref(
					session,
					nacControl.id,
					client.options.legalLinks?.privacyPolicy?.href
				)
			);
			setControlLabelText(noticeLink, nacLabel, text.language);
			activeNotice = {
				control: nacControl,
				hasLabel: nacLabel !== null && nacLabel.text !== '',
				session,
			};
		} else {
			activeNotice = null;
		}
		const signalControl = session.envelope.controls.find(
			(control) => control.kind === 'signal-status'
		);
		const entryRights = rightLinks.filter(
			(control) => (control.rights?.length ?? 0) > 0
		);
		showSignal =
			signalControl !== undefined &&
			(entryRights.length === 0 ||
				entryRights.some((control) => rightExercised(control)));
		if (showSignal && signalControl) {
			signalOutput.setAttribute('data-inth-control', signalControl.id);
			setControlLabelText(
				signalOutput,
				text.labelOf(signalControl),
				text.language
			);
			if (
				signalBoundSession !== session ||
				signalBoundId !== signalControl.id
			) {
				stopSignalBinding();
				signalBoundSession = session;
				signalBoundId = signalControl.id;
				unbindSignal = bindControl(
					session as unknown as BindingSession,
					signalControl.id,
					signalOutput
				);
			}
		} else {
			stopSignalBinding();
		}
		placeSiblings();
		// Match firstPaintPrivacyChoicesLink. A saved choice can still be
		// changed after the prompt closes. Disclosures stand on their own.
		const hasChoices =
			entryRights.length > 0 ||
			session.envelope.controls.some(
				(control) =>
					control.kind === 'purpose-switch' ||
					control.kind === 'objection-switch' ||
					control.kind === 'accept-all' ||
					control.kind === 'reject-all' ||
					(control.layer === 'settings' && control.kind.endsWith('-switch'))
			);
		if (!hasChoices) {
			hideLink();
			return;
		}
		const key = `${hasOptOut ? 'opt-out' : 'choices'}|${hasIcon ? '1' : '0'}|${label}|${rights}`;
		if (key === rendered) {
			return;
		}
		rendered = key;
		element.hidden = false;
		element.setAttribute('data-inth-rights', rights);
		element.setAttribute('data-opt-out-variant', 'privacy-choices');
		// California's opt-out icon follows the label where a right asks for
		// it; everywhere else the choicemark leads it.
		const icon = hasIcon
			? createOptOutIcon(noStyle ? undefined : classes.legalLinks.optOutIcon)
			: createPrivacyChoicesIcon(
					noStyle ? undefined : classes.legalLinks.privacyChoicesIcon
				);
		if (!noStyle) {
			const [, , width = 1, height = 1] = (
				hasIcon ? CPPA_OPT_OUT_ICON : PRIVACY_CHOICES_ICON
			).viewBox
				.split(/\s+/u)
				.map(Number);
			const iconHeight = hasIcon ? OPT_OUT_ICON_HEIGHT : CHOICEMARK_ICON_SIZE;
			icon.setAttribute('height', String(iconHeight));
			icon.setAttribute(
				'width',
				String(Math.round((iconHeight * width) / height))
			);
			icon.style.verticalAlign = 'middle';
			if (hasIcon) {
				icon.style.marginInlineStart = '0.25em';
			} else {
				icon.style.marginInlineEnd = '0.25em';
			}
		}
		if (hasIcon) {
			element.replaceChildren(label, icon);
		} else {
			element.replaceChildren(icon, label);
		}
	};

	render();
	const unsubscribe = client.subscribe(render);
	return {
		destroy() {
			unsubscribe();
			element.removeEventListener('click', onClick);
			stopWaiting();
			noticeCarrier.destroy();
			stopSignalBinding();
			status.remove();
			noticeLink.remove();
			signalOutput.remove();
		},
		element,
	};
};

/**
 * A "Your Privacy Choices" button for the page's footer.
 *
 * When it shows a right's title, such as California's "Do Not Sell or
 * Share My Personal Information", a click exercises that right as the
 * persistent link does, and the right's status shows after the button.
 * Otherwise a click opens the preference dialog.
 *
 * Hidden until a policy resolves, while an external source owns consent,
 * or when the visitor has no choices or rights. Notices and signal status
 * can still appear beside it. A right can request the CPPA opt-out icon.
 * Otherwise the link shows the choicemark (https://choicemark.org).
 *
 * @example
 * ```ts
 * const link = createPrivacyChoicesLink(inth);
 * document.querySelector('footer')?.append(link.element);
 * ```
 */
export const createPrivacyChoicesLink = function createPrivacyChoicesLink(
	client: ConsentClient,
	options: PrivacyChoicesLinkOptions = {}
): PrivacyChoicesLinkHandle {
	const element = document.createElement('button');
	element.type = 'button';
	return bindPrivacyChoicesLink(client, element, options);
};

/**
 * Automatically bind every `[data-inth-privacy-choices]` element in the document
 * and keep newly inserted elements wired until the returned disposer runs.
 *
 * @internal
 */
export const attachPrivacyChoicesLinks = function attachPrivacyChoicesLinks(
	client: ConsentClient
): () => void {
	if (typeof document === 'undefined') {
		return () => undefined;
	}
	const bound = new Map<HTMLElement, PrivacyChoicesLinkHandle<HTMLElement>>();
	const selector = `[${PRIVACY_CHOICES_ATTRIBUTE}]`;

	const sync = (): void => {
		const present = new Set<HTMLElement>();
		for (const node of document.querySelectorAll<HTMLElement>(selector)) {
			present.add(node);
			if (!bound.has(node)) {
				bound.set(node, bindPrivacyChoicesLink(client, node));
			}
		}
		for (const [el, handle] of bound) {
			if (!present.has(el)) {
				handle.destroy();
				bound.delete(el);
			}
		}
	};

	sync();
	let observer: MutationObserver | null = null;
	if (typeof MutationObserver !== 'undefined' && document.documentElement) {
		observer = new MutationObserver(sync);
		observer.observe(document.documentElement, {
			attributeFilter: [PRIVACY_CHOICES_ATTRIBUTE],
			attributes: true,
			childList: true,
			subtree: true,
		});
	}

	return () => {
		observer?.disconnect();
		observer = null;
		for (const handle of bound.values()) {
			handle.destroy();
		}
		bound.clear();
	};
};
