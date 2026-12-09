/**
 * Canonical data-testid contract. Every test-id emitted by prebuilt UI in any
 * framework (@inth/react, @inth/svelte, @inth/vue, @inth/ui) MUST appear in
 * this file. The `testid-lint` rule enforces this at build time.
 *
 * Naming rules:
 * - kebab-case only
 * - prefix by component family: `consent-banner-*`, `consent-dialog-*`,
 *   `consent-widget-*`, `iab-consent-banner-*`, `iab-consent-dialog-*`,
 *   `consent-gate-*`, `branding-*`
 * - interpolated test-ids use a suffix token documented in PATTERNS below
 */

export const TEST_IDS = {
	branding: {
		icon: 'branding-icon',
		link: 'branding-link',
	},
	/** Standalone consent atoms rendered by the Vue kernel components. */
	consentAtoms: {
		actions: 'consent-actions',
		description: 'consent-description',
		legalLinks: 'consent-legal-links',
		link: 'consent-link',
		switch: 'consent-switch',
		tag: 'consent-tag',
	},
	consentBanner: {
		acceptButton: 'consent-banner-accept-button',
		announcement: 'consent-banner-announcement',
		body: 'consent-banner-body',
		branding: 'consent-banner-branding',
		card: 'consent-banner-card',
		categoryGroup: 'consent-banner-category-group',
		// The × in the container's corner, when the envelope offers Close.
		close: 'consent-banner-close',
		confirm: 'consent-banner-confirm',
		confirmAllow: 'consent-banner-confirm-allow',
		confirmCancel: 'consent-banner-confirm-cancel',
		customizeButton: 'consent-banner-customize-button',
		description: 'consent-banner-description',
		dismissButton: 'consent-banner-dismiss-button',
		doneButton: 'consent-banner-done-button',
		expandPanel: 'consent-banner-expand-panel',
		footer: 'consent-banner-footer',
		footerSubGroup: 'consent-banner-footer-sub-group',
		header: 'consent-banner-header',
		overlay: 'consent-banner-overlay',
		preferencesRow: 'consent-banner-preferences-row',
		rejectButton: 'consent-banner-reject-button',
		// Footer group holding persistent-right links (opt-out, preferences).
		rights: 'consent-banner-rights',
		root: 'consent-banner-root',
		saveButton: 'consent-banner-save-button',
		settingsClose: 'consent-banner-settings-close',
		shell: 'consent-banner-shell',
		status: 'consent-banner-status',
		title: 'consent-banner-title',
	},
	consentDialog: {
		acceptAll: 'consent-dialog-accept-all',
		advertisingRow: 'consent-dialog-advertising-row',
		branding: 'consent-dialog-branding',
		card: 'consent-dialog-card',
		categoryGroup: 'consent-dialog-category-group',
		close: 'consent-dialog-close',
		confirm: 'consent-dialog-confirm',
		confirmAllow: 'consent-dialog-confirm-allow',
		confirmCancel: 'consent-dialog-confirm-cancel',
		content: 'consent-dialog-content',
		copyReference: 'consent-dialog-copy-reference',
		description: 'consent-dialog-description',
		done: 'consent-dialog-done',
		footer: 'consent-dialog-footer',
		header: 'consent-dialog-header',
		intro: 'consent-dialog-intro',
		// Vue reusable legal-links wrapper; React exposes per-link ids only.
		legalLinks: 'consent-legal-links',
		overlay: 'consent-dialog-overlay',
		preferencesPanel: 'consent-dialog-preferences-panel',
		preferencesRow: 'consent-dialog-preferences-row',
		receipt: 'consent-dialog-receipt',
		receiptDetails: 'consent-dialog-receipt-details',
		receiptToggle: 'consent-dialog-receipt-toggle',
		referenceField: 'consent-dialog-reference-field',
		rejectAll: 'consent-dialog-reject-all',
		root: 'consent-dialog-root',
		saveButton: 'consent-dialog-save-button',
		savedCue: 'consent-dialog-saved-cue',
		sheet: 'consent-dialog-sheet',
		sheetClose: 'consent-dialog-sheet-close',
		sheetDone: 'consent-dialog-sheet-done',
		status: 'consent-dialog-status',
		title: 'consent-dialog-title',
		trigger: 'consent-dialog-trigger',
	},
	consentGate: {
		button: 'consent-gate-button',
		placeholder: 'consent-gate-placeholder',
		title: 'consent-gate-title',
	},
	consentManager: {
		accordion: 'consent-manager-accordion',
		footer: 'consent-manager-footer',
		root: 'consent-manager-root',
	},
	consentPreferencesAnchor: 'consent-preferences-anchor',
	consentWidget: {
		accordion: 'consent-widget-accordion',
		branding: 'consent-widget-branding',
		footer: 'consent-widget-footer',
		footerAcceptAllButton: 'consent-widget-footer-accept-all-button',
		/** React v3 widget variant of the accept action. */
		footerAcceptButton: 'consent-widget-footer-accept-button',
		footerCustomizeButton: 'consent-widget-footer-customize-button',
		footerSaveButton: 'consent-widget-footer-save-button',
		footerSubGroup: 'consent-widget-footer-sub-group',
		optInLink: 'consent-widget-opt-in-link',
		optOut: 'consent-widget-opt-out',
		optOutButton: 'consent-widget-opt-out-button',
		optOutDescription: 'consent-widget-opt-out-description',
		optOutHeading: 'consent-widget-opt-out-heading',
		optOutReceipt: 'consent-widget-opt-out-receipt',
		optOutRecordedAt: 'consent-widget-opt-out-recorded-at',
		optOutReference: 'consent-widget-opt-out-reference',
		optOutStatus: 'consent-widget-opt-out-status',
		rejectButton: 'consent-widget-reject-button',
		root: 'consent-widget-root',
	},
	iabConsentBanner: {
		acceptButton: 'iab-consent-banner-accept-button',
		branding: 'iab-consent-banner-branding',
		card: 'iab-consent-banner-card',
		// Close affordance of the React banner.
		closeButton: 'iab-consent-banner-close-button',
		customizeButton: 'iab-consent-banner-customize-button',
		// The React banner's expanding choices panel.
		expandPanel: 'iab-consent-banner-expand-panel',
		footer: 'iab-consent-banner-footer',
		header: 'iab-consent-banner-header',
		overlay: 'iab-consent-banner-overlay',
		// Opens the IAB dialog on the vendors tab; Vue-only surface affordance.
		partnersLink: 'iab-consent-banner-partners-link',

		rejectButton: 'iab-consent-banner-reject-button',
		root: 'iab-consent-banner-root',
		// The positioned shell the React banner's card sits in.
		shell: 'iab-consent-banner-shell',
	},
	iabConsentDialog: {
		branding: 'iab-consent-dialog-branding',
		card: 'iab-consent-dialog-card',
		// Close affordance rendered by the Vue IAB dialog card.
		closeButton: 'iab-consent-dialog-close',
		// Informational Features section; it must never hold a control.
		features: 'iab-consent-dialog-features',

		overlay: 'iab-consent-dialog-overlay',
		root: 'iab-consent-dialog-root',
		saveButton: 'iab-consent-dialog-save-button',
	},
	/** The IAB folding panel: its purposes/vendors tabs and load-error fallback. */
	iabFoldingPanel: {
		error: 'iab-folding-panel-error',
		purposesTab: 'iab-folding-tab-purposes',
		retryButton: 'iab-folding-panel-retry',
		vendorsTab: 'iab-folding-tab-vendors',
	},
	optInConfirmation: {
		cancelButton: 'opt-in-confirmation-cancel-button',
		card: 'opt-in-confirmation-card',
		confirmButton: 'opt-in-confirmation-confirm-button',
		description: 'opt-in-confirmation-description',
		footer: 'opt-in-confirmation-footer',
		header: 'opt-in-confirmation-header',
		overlay: 'opt-in-confirmation-overlay',
		root: 'opt-in-confirmation-root',
		title: 'opt-in-confirmation-title',
	},
	optOutConfirmation: {
		card: 'opt-out-confirmation-card',
		description: 'opt-out-confirmation-description',
		doneButton: 'opt-out-confirmation-done-button',
		footer: 'opt-out-confirmation-footer',
		header: 'opt-out-confirmation-header',
		overlay: 'opt-out-confirmation-overlay',
		preferencesLink: 'opt-out-confirmation-preferences-link',
		receipt: 'opt-out-confirmation-receipt',
		recordedAt: 'opt-out-confirmation-recorded-at',
		reference: 'opt-out-confirmation-reference',
		root: 'opt-out-confirmation-root',
		status: 'opt-out-confirmation-status',
		title: 'opt-out-confirmation-title',
	},
	privacyChoicesLink: 'privacy-choices-link',
	/** The choicemark beside `PrivacyChoicesLink` where no right asks for the CPPA icon. */
	privacyChoicesLinkIcon: 'privacy-choices-icon',
	/** The status after `PrivacyChoicesLink` once the right it is named after is exercised. */
	privacyChoicesLinkStatus: 'privacy-choices-link-status',
	/** Contract-2 session surfaces (envelope links, the two-step lift confirmation). */
	session: {
		// The stale-view note when the choices are open in place on the banner.
		bannerStaleView: 'consent-banner-stale',
		cancel: 'consent-dialog-cancel',
		confirmLiftCancel: 'consent-widget-confirm-opt-back-in-cancel',
		confirmLiftYes: 'consent-widget-confirm-opt-back-in-yes',
		confirmOptBackIn: 'consent-widget-confirm-opt-back-in',
		optOutIcon: 'consent-opt-out-icon',
		persistentLinks: 'consent-persistent-links',
		signalStatus: 'consent-control-signal-status',
		staleView: 'consent-dialog-stale',
	},
	vuePrimitive: {
		// Generic Vue wrapper around rendered policy action buttons.
		actions: 'consent-actions',
		// Generic Vue switch story/IAB switch id; consent-widget switches use patterned ids.
		switch: 'consent-switch',
	},
} as const;

/**
 * Patterns for interpolated test-ids (variable suffixes).
 * testid-lint treats a matching prefix as valid; each capture group must be a
 * kebab-case identifier ([a-z][a-z0-9-]*).
 */
export const TEST_ID_PATTERNS = [
	/^consent-banner-legal-link-(?:privacyPolicy|cookiePolicy|termsOfService)$/u,
	/^consent-dialog-legal-link-(?:privacyPolicy|cookiePolicy|termsOfService)$/u,
	// Persistent-right links in the banner footer, keyed by right
	// (`opt-out`, `preferences`). Kept kebab-case so the dynamic probe matches.
	/^consent-banner-right-link-[a-z][a-z0-9-]*$/u,
	// The consent UI: one rights row and its two options per right,
	// and one switch per category in the banner's category group.
	/^consent-banner-rights-row-[a-z][a-z0-9-]*$/u,
	/^consent-banner-right-option-[a-z][a-z0-9-]*-(?:protect|allow)$/u,
	/^consent-banner-category-switch-[a-z][a-z0-9-]*$/u,
	// The consent UI vendors: a trigger and a table per category, and
	// one switch per vendor, keyed `<category>-<vendor id>` as in the widget.
	/^consent-banner-vendor-trigger-[a-z][a-z0-9-]*$/u,
	/^consent-banner-vendor-table-[a-z][a-z0-9-]*$/u,
	/^consent-banner-vendor-switch-[a-z][a-z0-9-]*-[a-z0-9][a-z0-9._-]*$/u,
	// The same parts in the Privacy Choices dialog.
	/^consent-dialog-rights-row-[a-z][a-z0-9-]*$/u,
	/^consent-dialog-right-option-[a-z][a-z0-9-]*-(?:protect|allow)$/u,
	/^consent-dialog-category-switch-[a-z][a-z0-9-]*$/u,
	/^consent-dialog-vendor-trigger-[a-z][a-z0-9-]*$/u,
	/^consent-dialog-vendor-table-[a-z][a-z0-9-]*$/u,
	/^consent-dialog-vendor-switch-[a-z][a-z0-9-]*-[a-z0-9][a-z0-9._-]*$/u,
	/^consent-widget-accordion-item-[a-z][a-z0-9-]*$/u,
	/^consent-widget-accordion-trigger-[a-z][a-z0-9-]*$/u,
	/^consent-widget-accordion-arrow-[a-z][a-z0-9-]*$/u,
	/^consent-widget-accordion-content-[a-z][a-z0-9-]*$/u,
	/^consent-widget-switch-[a-z][a-z0-9-]*$/u,
	/^consent-widget-restriction-[a-z][a-z0-9-]*$/u,
	// Contract 2: a row's pack description and note, keyed by row id.
	/^consent-widget-description-[a-z][a-z0-9:./-]*$/u,
	/^consent-widget-note-[a-z][a-z0-9:./-]*$/u,
	// Contract 2: the dialog's section headings (`rights`, `choices`).
	/^consent-dialog-heading-[a-z][a-z0-9-]*$/u,
	// Vendor rows nested under a category, rendered by React, Vue and
	// Svelte. Vendor ids are lowercase slugs that may contain dots.
	/^consent-widget-vendor-list-[a-z][a-z0-9-]*$/u,
	/^consent-widget-vendor-hint-[a-z][a-z0-9-]*$/u,
	// Per-vendor ids are `<category>-<vendor id>`, since one vendor can sit
	// under several categories. Each vendor is a collapsible card of its own.
	/^consent-widget-vendor-item-[a-z][a-z0-9-]*-[a-z0-9][a-z0-9._-]*$/u,
	/^consent-widget-vendor-trigger-[a-z][a-z0-9-]*-[a-z0-9][a-z0-9._-]*$/u,
	// The name span is the switch's `aria-describedby` target; a test id
	// here lets the parity normalizer mask the id in every framework.
	/^consent-widget-vendor-name-[a-z][a-z0-9-]*-[a-z0-9][a-z0-9._-]*$/u,
	/^consent-widget-vendor-content-[a-z][a-z0-9-]*-[a-z0-9][a-z0-9._-]*$/u,
	/^consent-widget-vendor-switch-[a-z][a-z0-9-]*-[a-z0-9][a-z0-9._-]*$/u,
	/^stack-item-[a-z0-9][a-z0-9-]*$/u,
	/^purpose-item-[a-z0-9][a-z0-9-]*$/u,
	// A GVL numbers purposes, special purposes, features and special
	// features independently, so `1` names four different rows. The
	// display model in `@inth/sdk/iab/headless` namespaces them; these are the
	// three namespaces `purpose-item-*` does not already cover.
	/^special-purpose-item-[a-z0-9][a-z0-9-]*$/u,
	/^special-feature-item-[a-z0-9][a-z0-9-]*$/u,
	/^feature-item-[a-z0-9][a-z0-9-]*$/u,
	/^vendor-[a-z0-9][a-z0-9-]*$/u,
	// One row per GVL vendor in the IAB vendor lists, keyed by vendor id.
	/^iab-vendor-[a-z0-9][a-z0-9-]*$/u,
	// One row per Google Ad Tech Provider in the IAB vendor list, keyed by provider id.
	/^iab-ad-tech-provider-[a-z0-9][a-z0-9-]*$/u,
	// Contract-2 session surfaces. The links group is keyed by the surface
	// (`banner`, `dialog`); the others by envelope control id or right id,
	// which may contain `:`, `@`, `#` and dots (`right:us-ca:sale-share`).
	/^consent-[a-z][a-z0-9-]*-links$/u,
	/^consent-control-status-[a-z][a-z0-9:@#._-]*$/u,
	/^consent-control-opt-back-in-[a-z][a-z0-9:@#._-]*$/u,
	/^consent-widget-nested-[a-z][a-z0-9:@#._-]*$/u,
	/^consent-control-[a-z][a-z0-9:@#._-]*$/u,
	/^consent-banner-objection-[a-z][a-z0-9:@#._-]*$/u,
	/^consent-banner-right-link-[a-z][a-z0-9:@#._-]*$/u,
	/^consent-widget-accordion-item-[a-z][a-z0-9:@#._-]*$/u,
	/^consent-widget-switch-[a-z][a-z0-9:@#._-]*$/u,
] as const;

const flatten = function flatten(value: unknown, out: Set<string>): void {
	if (typeof value === 'string') {
		out.add(value);
		return;
	}
	if (value && typeof value === 'object') {
		for (const v of Object.values(value)) {
			flatten(v, out);
		}
	}
};

const allIds = new Set<string>();
flatten(TEST_IDS, allIds);

export const ALL_TEST_IDS: ReadonlySet<string> = allIds;

export const isCanonicalTestId = function isCanonicalTestId(
	id: string
): boolean {
	if (ALL_TEST_IDS.has(id)) {
		return true;
	}
	return TEST_ID_PATTERNS.some((re) => re.test(id));
};
