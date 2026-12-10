/**
 * The stock UI's English wording: every string the SDK's stock surfaces
 * show under contract 2, as template slots. English is authoritative.
 *
 * `from` names the `@inth/sdk-translations` key whose English is this exact
 * text; `scripts/generate-stock-translations.ts` copies that key's other
 * languages into `stock-translations.ts`, only while the English still
 * matches. A slot without `from` is English only: other languages fall back
 * to the English row, tagged `en` (D14, §5.4).
 *
 * `locked` marks statutory text: code and project wording cannot replace
 * it, and a pack's `terms` for the slot win over it.
 */

import type { Activity, Purpose } from '../types';

export interface StockText {
	readonly text: string;
	readonly locked?: true;
	readonly from?: string;
}

/**
 * The Privacy Choices panel's own wording: the always-on row of strictly
 * necessary uses, the rights row's two options and the vendor table. They
 * are named slots like the rest (`STOCK_UI_SLOTS`), listed last; some take
 * variables the SDK fills (`{count}`, `{category}`, `{vendor}`), with one
 * slot per plural form it shows, so `STOCK_PANEL_SLOTS` names them for
 * surfaces that format slots without those variables.
 */
// oxlint-disable-next-line sort-keys -- Template order is semantic (§10.4).
export const STOCK_PANEL_ENGLISH = {
	'necessary.title': {
		from: 'consentTypes.necessary.title',
		text: 'Strictly Necessary',
	},
	'necessary.description': {
		from: 'consentTypes.necessary.description',
		text: 'These cookies are essential for the website to function properly and cannot be disabled.',
	},
	'status.always-on': { from: 'privacyChoices.alwaysOn', text: 'Always on' },
	'right.option.protect': {
		from: 'privacyChoices.optOutOption',
		text: 'Opt out',
	},
	'right.option.allow': { from: 'privacyChoices.allow', text: 'Allow' },
	'confirm.opt-back-in.description': {
		from: 'optOut.optInDescription',
		text: 'Confirming ends your opt-out on this browser.',
	},
	'vendors.view': {
		from: 'privacyChoices.vendorsView',
		text: 'View {count} vendors',
	},
	'vendors.view-one': {
		from: 'privacyChoices.vendorsViewOne',
		text: 'View 1 vendor',
	},
	'vendors.hide': {
		from: 'privacyChoices.vendorsHide',
		text: 'Hide {count} vendors',
	},
	'vendors.hide-one': {
		from: 'privacyChoices.vendorsHideOne',
		text: 'Hide 1 vendor',
	},
	'vendors.for': { from: 'privacyChoices.vendorsFor', text: 'for {category}' },
	'vendors.on-count': {
		from: 'privacyChoices.vendorsOnCount',
		text: '{count} on',
	},
	'vendors.table': {
		from: 'privacyChoices.vendorsTable',
		text: '{category} vendors',
	},
	'vendors.column.vendor': {
		from: 'privacyChoices.vendorColumn',
		text: 'Vendor',
	},
	'vendors.column.purpose': {
		from: 'privacyChoices.purposeColumn',
		text: 'Purpose',
	},
	'vendors.column.policy': {
		from: 'privacyChoices.policyColumn',
		text: 'Privacy policy',
	},
	'vendors.column.switch': { from: 'privacyChoices.switchColumn', text: 'On' },
	'vendors.policy': {
		from: 'privacyChoices.vendorPolicy',
		text: '{vendor} privacy policy',
	},
	// A category's vendors as a sheet over the dialog, on a phone.
	'vendors.close': {
		from: 'privacyChoices.vendorsClose',
		text: 'Close {category} vendors',
	},
	'vendors.sheet-intro': {
		from: 'privacyChoices.nestedSheetNote',
		text: 'Changes apply when you save in Privacy settings.',
	},
	'dialog.sheet-note': {
		from: 'privacyChoices.saveInSettings',
		text: 'Save your choices in Privacy settings',
	},
} as const satisfies Readonly<Record<string, StockText>>;

/** Named slots, in the order the template set lists them (first layer first). */
// oxlint-disable-next-line sort-keys -- Template order is semantic (§10.4).
export const STOCK_ENGLISH = {
	// The first-layer notice (§10.4: its rows version the notice).
	'firstLayer.title': {
		from: 'privacyChoices.optInTitle',
		text: 'Your privacy choices',
	},
	'firstLayer.body': {
		from: 'cookieBanner.description',
		text: 'This site uses cookies to improve your browsing experience, analyze site traffic, and show personalized content.',
	},
	// Persistent-link notices.
	'noticeAtCollection.title': {
		// Cal. Code Regs. tit. 11, § 7012: the link is titled "Notice at Collection".
		locked: true,
		text: 'Notice at Collection',
	},
	'settingsLink.label': {
		from: 'privacyChoices.euDialogTitle',
		text: 'Privacy settings',
	},
	// Footer buttons and fixed envelope controls (`control.<control id>`).
	'control.accept-all': {
		from: 'privacyChoices.acceptAll',
		text: 'Accept all',
	},
	'control.reject-all': {
		from: 'privacyChoices.rejectAll',
		text: 'Reject all',
	},
	'control.settings-link': { from: 'common.customize', text: 'Customize' },
	'control.acknowledge': { from: 'common.acknowledge', text: 'OK' },
	'control.close': { from: 'privacyChoices.close', text: 'Close' },
	'control.save': { from: 'privacyChoices.saveChoices', text: 'Save choices' },
	'control.signal-status': {
		// Cal. Code Regs. tit. 11, § 7025(c)(6): "Opt-Out Request Honored".
		locked: true,
		text: 'Opt-Out Request Honored',
	},
	// Rights: status, "allow again" and the two-step lift (§10.7).
	'status.exercised': {
		from: 'privacyChoices.requestHonored',
		text: 'Request honored',
	},
	'control.opt-back-in': {
		from: 'optOut.optInConfirm',
		text: 'Opt back in',
	},
	'confirm.opt-back-in': {
		from: 'privacyChoices.confirmOptBackIn',
		text: 'Confirm that you want to opt back in.',
	},
	'confirm.opt-back-in.yes': {
		from: 'privacyChoices.confirm',
		text: 'Confirm',
	},
	'control.cancel': {
		from: 'privacyChoices.confirmKeepOptedOut',
		text: 'Keep opted out',
	},
	// Row notes.
	'note.needs-guardian': {
		from: 'privacyChoices.needsGuardian',
		text: 'Needs a parent or guardian',
	},
	'note.stale-view': {
		from: 'privacyChoices.staleView',
		text: 'A choice changed since you opened this. Review and save again.',
	},
	'note.signal-active': {
		from: 'optOut.lockedByGpc',
		text: "Your browser's Global Privacy Control signal is on, so this stays off.",
	},
	'note.right-exercised': {
		from: 'privacyChoices.offBecauseOptedOut',
		text: 'Off because you opted out.',
	},
	'note.prohibited': {
		from: 'privacyChoices.notAvailableHere',
		text: 'Not available where you are.',
	},
	// Persistent links and the settings trigger.
	'links.label': {
		from: 'privacyChoices.privacyLinks',
		text: 'Privacy links',
	},
	'link.privacy-policy': {
		from: 'legalLinks.privacyPolicy',
		text: 'Privacy Policy',
	},
	'link.cookie-policy': {
		from: 'legalLinks.cookiePolicy',
		text: 'Cookie Policy',
	},
	'link.privacy-choices': {
		from: 'rights.privacyChoices',
		text: 'Your Privacy Choices',
	},
	'trigger.label': { from: 'trigger.label', text: 'Open privacy settings' },
	// The settings dialog.
	'dialog.title': {
		from: 'privacyChoices.euDialogTitle',
		text: 'Privacy settings',
	},
	'dialog.intro': {
		from: 'consentManagerDialog.description',
		text: 'Customize your privacy settings here. You can choose which types of cookies and tracking technologies you allow.',
	},
	'dialog.close': { from: 'privacyChoices.close', text: 'Close' },
	'dialog.done': { from: 'privacyChoices.done', text: 'Done' },
	'dialog.saved-cue': { from: 'privacyChoices.savedCue', text: 'Saved' },
	'dialog.heading.rights': {
		from: 'privacyChoices.yourRights',
		text: 'Your rights',
	},
	'dialog.heading.choices': {
		from: 'privacyChoices.yourChoices',
		text: 'Your choices',
	},
	// Screen-reader announcements.
	'announce.saved': {
		from: 'privacyChoices.announceChoicesSaved',
		text: 'Choices saved.',
	},
	'announce.rejected': {
		from: 'privacyChoices.announceOptionalOff',
		text: 'Optional uses turned off.',
	},
	'announce.expanded': {
		from: 'privacyChoices.panelExpanded',
		text: 'More options shown.',
	},
	// The Privacy Choices panel: always-on row, rights options, vendor table.
	...STOCK_PANEL_ENGLISH,
} as const satisfies Readonly<Record<string, StockText>>;

/** A purpose row's label and description (`control.purpose:<q>`, `…description`). */
export const STOCK_PURPOSES: Readonly<
	Record<Purpose, { title: StockText; description: StockText }>
> = {
	analytics: {
		description: {
			from: 'consentTypes.analytics.description',
			text: 'These cookies help us understand how visitors interact with the website and improve its performance.',
		},
		title: { from: 'consentTypes.analytics.title', text: 'Analytics' },
	},
	experience: {
		description: {
			from: 'consentTypes.experience.description',
			text: 'These cookies help us provide a better user experience and test new features.',
		},
		title: { from: 'consentTypes.experience.title', text: 'Experience' },
	},
	functionality: {
		description: {
			from: 'consentTypes.functionality.description',
			text: 'These cookies enable enhanced functionality and personalization of the website.',
		},
		title: { from: 'consentTypes.functionality.title', text: 'Functionality' },
	},
	marketing: {
		description: {
			from: 'consentTypes.marketing.description',
			text: 'These cookies are used to deliver relevant advertisements and track their effectiveness.',
		},
		title: { from: 'consentTypes.marketing.title', text: 'Marketing' },
	},
	necessary: {
		description: {
			from: 'consentTypes.necessary.description',
			text: 'These cookies are essential for the website to function properly and cannot be disabled.',
		},
		title: { from: 'consentTypes.necessary.title', text: 'Strictly Necessary' },
	},
};

/** An activity as a separate switch names it. English only. */
export const STOCK_ACTIVITIES: Readonly<Record<Activity, StockText>> = {
	'device-access': { text: 'Storing or reading information on your device' },
	processing: { text: 'Using your information' },
	profiling: { text: 'Profiling' },
	sale: { text: 'Selling your personal information' },
	'sensitive-use': { text: 'Using sensitive information' },
	share: { text: 'Sharing for cross-context advertising' },
	'targeted-ads': { text: 'Targeted advertising' },
};

/**
 * How per-control labels are composed (English only): a separate switch is
 * `{operation}: {activity}`; a guardian or self step wraps the row's label.
 */
export const STOCK_PATTERNS = {
	guardian: { text: 'Parent or guardian agrees: {label}' },
	self: { text: 'I agree: {label}' },
	separate: { text: '{operation}: {activity}' },
} as const satisfies Readonly<Record<string, StockText>>;

/** The slot a purpose row's label or description is in. */
export const purposeSlot = (purpose: Purpose): string =>
	`control.purpose:${purpose}`;
export const purposeDescriptionSlot = (purpose: Purpose): string =>
	`control.purpose:${purpose}.description`;

/** Every fixed slot with its English, purpose rows included. */
export const stockSources = function stockSources(): [string, StockText][] {
	return [
		...Object.entries(STOCK_ENGLISH),
		...Object.entries(STOCK_PURPOSES).flatMap(
			([purpose, { title, description }]): [string, StockText][] => [
				[purposeSlot(purpose as Purpose), title],
				[purposeDescriptionSlot(purpose as Purpose), description],
			]
		),
	];
};
