/**
 * The persistent "Your Privacy Choices" link for the page's footer.
 *
 * @packageDocumentation
 */

import { placedPersistent } from '@inth/sdk-ui/utils/envelope-controller-banner';
import {
	createSurfaceText,
	rightExercised,
} from '@inth/sdk-ui/utils/envelope-surface';
import {
	CPPA_OPT_OUT_ICON,
	OPT_OUT_ICON_KIND,
} from '@inth/sdk-ui/utils/opt-out-icon';
import { PRIVACY_CHOICES_ICON } from '@inth/sdk-ui/utils/privacy-choices-icon';

import type { ConsentClient } from '../consent-client.model';
import { classes } from '../generated/styles';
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
export interface PrivacyChoicesLinkHandle {
	/** The button. Place it in the page, for example in the footer. */
	readonly element: HTMLButtonElement;
	/**
	 * Stop following the client. The button stays where it was placed; the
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
 * A "Your Privacy Choices" button for the page's footer.
 *
 * When it shows a right's title, such as California's "Do Not Sell or
 * Share My Personal Information", a click exercises that right as the
 * persistent link does, and the right's status shows after the button.
 * Otherwise a click opens the preference dialog.
 *
 * Hidden before a policy resolves or while an external consent source owns
 * consent. Shows the CPPA opt-out icon when a right asks for it, and the
 * choicemark (https://choicemark.org) otherwise.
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
	element.setAttribute('data-testid', 'privacy-choices-link');
	if (options.className) {
		element.className = options.className;
	}
	const status = document.createElement('output');
	status.setAttribute('data-testid', 'privacy-choices-link-status');
	/** Whether the right's status should show after the button. */
	let showStatus = false;
	/** Waits for the page to place the button, so the status can follow it. */
	let placement: MutationObserver | null = null;
	const stopWaiting = function stopWaiting(): void {
		placement?.disconnect();
		placement = null;
	};
	// The button is often created before the page places it, as on a
	// returning visit whose right is already exercised. `after()` does
	// nothing without a parent, so wait for one.
	const placeStatus = function placeStatus(): void {
		if (!showStatus) {
			stopWaiting();
			status.remove();
			return;
		}
		if (element.parentNode) {
			stopWaiting();
			if (status.previousSibling !== element) {
				element.after(status);
			}
			return;
		}
		if (placement === null && typeof MutationObserver !== 'undefined') {
			placement = new MutationObserver(placeStatus);
			placement.observe(document, { childList: true, subtree: true });
		}
	};
	/** The right link whose title the button shows, which a click presses. */
	let pressedRight: string | null = null;
	element.addEventListener('click', () => {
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
	});

	let rendered: string | null = null;
	// oxlint-disable-next-line complexity -- Straightforward state-to-DOM projection.
	const render = function render(): void {
		const snapshot = client.getSnapshot();
		const session = sessionOf(client.kernel);
		if (
			snapshot.policyPending ||
			snapshot.externalPermissions !== undefined ||
			!session?.envelope
		) {
			pressedRight = null;
			showStatus = false;
			placeStatus();
			if (rendered !== '') {
				rendered = '';
				element.hidden = true;
				element.replaceChildren();
				element.removeAttribute('data-inth-rights');
				element.removeAttribute('data-opt-out-variant');
			}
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
			text.slot('link.privacy-choices')?.text ||
			'Your Privacy Choices';
		showStatus = Boolean(
			primaryRight && pressedRight && rightExercised(primaryRight)
		);
		if (showStatus) {
			status.textContent = ` ${text.slot('status.exercised')?.text ?? ''}`;
		}
		placeStatus();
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
			? createOptOutIcon(
					options.noStyle ? undefined : classes.legalLinks.optOutIcon
				)
			: createPrivacyChoicesIcon(
					options.noStyle ? undefined : classes.legalLinks.privacyChoicesIcon
				);
		if (!options.noStyle) {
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
			stopWaiting();
			status.remove();
		},
		element,
	};
};
