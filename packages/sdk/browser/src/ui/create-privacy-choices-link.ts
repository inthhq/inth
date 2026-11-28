/**
 * The persistent "Your Privacy Choices" link for the page's footer.
 *
 * @packageDocumentation
 */

import type { OptOutLinkVariant } from '@inth/sdk-core';
import { createSurfaceText } from '@inth/sdk-ui/utils/envelope-surface';
import {
	CPPA_OPT_OUT_ICON,
	OPT_OUT_ICON_KIND,
} from '@inth/sdk-ui/utils/opt-out-icon';
import { warnIgnoredPrivacyChoicesLinkProps } from '@inth/sdk-ui/utils/privacy-choices-link-warning';

import type { ConsentClient } from '../consent-client.model';
import { classes } from '../generated/styles';
import { createOptOutIcon } from './create-opt-out-icon';
import { sessionOf } from './mount-client-session-ui';

/** The opt-out icon's height in the link, in CSS pixels. */
const OPT_OUT_ICON_HEIGHT = 14;

/** Options for {@link createPrivacyChoicesLink}. */
export interface PrivacyChoicesLinkOptions {
	/**
	 * @deprecated Ignored on the policies session: the active policy decides
	 * the link's label and icon.
	 */
	variant?: OptOutLinkVariant;
	/**
	 * @deprecated Ignored on the policies session: the active policy decides
	 * the link's label and icon.
	 */
	label?: string;
	/**
	 * @deprecated Ignored on the policies session: the active policy decides
	 * the link's label and icon.
	 */
	children?: string;
	/** Class names for the button. */
	className?: string;
	/** Leave the opt-out icon unsized, for fully custom CSS. */
	noStyle?: boolean;
}

/** A mounted "Your Privacy Choices" link. */
export interface PrivacyChoicesLinkHandle {
	/** The button. Place it in the page, for example in the footer. */
	readonly element: HTMLButtonElement;
	/** Stop following the client. The button stays where it was placed. */
	destroy: () => void;
}

/**
 * A "Your Privacy Choices" button that opens the preference dialog.
 *
 * Hidden before a policy resolves or while an external consent source owns
 * consent. Shows the California opt-out icon when the active policy offers
 * persistent opt-out rights.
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
	element.addEventListener('click', () => {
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
			if (rendered !== '') {
				rendered = '';
				element.hidden = true;
				element.replaceChildren();
				element.removeAttribute('data-inth-rights');
				element.removeAttribute('data-opt-out-variant');
			}
			return;
		}
		warnIgnoredPrivacyChoicesLinkProps({
			children: options.label !== undefined || options.children !== undefined,
			childrenProp: options.label === undefined ? 'children' : 'label',
			variant: options.variant !== undefined,
		});
		const rightLinks = session.envelope.controls.filter(
			(control) => control.kind === 'right-link'
		);
		const rights = rightLinks
			.flatMap((control) => control.rights ?? [])
			.join(' ');
		const marked = rightLinks.find(
			(control) => control.icon === OPT_OUT_ICON_KIND
		);
		const hasOptOut = rightLinks.length > 0;
		const showIcon = marked !== undefined;
		const text = createSurfaceText({
			language: session.view?.wording?.language ?? 'en',
			slotText: (slot) => session.slotText(slot),
		});
		const label =
			(marked
				? text.persistentLinkLabel(marked)
				: text.slot('link.privacy-choices')?.text) || 'Your Privacy Choices';
		const key = `${hasOptOut ? 'opt-out' : 'choices'}|${label}|${showIcon ? 1 : 0}|${rights}`;
		if (key === rendered) {
			return;
		}
		rendered = key;
		element.hidden = false;
		element.setAttribute('data-inth-rights', rights);
		if (showIcon) {
			element.setAttribute('data-opt-out-variant', 'privacy-choices');
		} else {
			element.removeAttribute('data-opt-out-variant');
		}
		if (showIcon) {
			const icon = createOptOutIcon(
				options.noStyle ? undefined : classes.legalLinks.optOutIcon
			);
			if (!options.noStyle) {
				const [, , width = 30, height = 14] = CPPA_OPT_OUT_ICON.viewBox
					.split(/\s+/u)
					.map(Number);
				icon.setAttribute('height', String(OPT_OUT_ICON_HEIGHT));
				icon.setAttribute(
					'width',
					String(Math.round((OPT_OUT_ICON_HEIGHT * width) / height))
				);
				icon.style.verticalAlign = 'middle';
				icon.style.marginInlineEnd = '0.25em';
			}
			element.replaceChildren(icon, label);
		} else {
			element.replaceChildren(label);
		}
	};

	render();
	const unsubscribe = client.subscribe(render);
	return {
		destroy: unsubscribe,
		element,
	};
};
