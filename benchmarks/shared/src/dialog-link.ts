/**
 * The page links that open the consent dialog: `PrivacyChoicesLink` and the
 * script tag's `#inth-preferences` anchor. Pages without either, such as
 * the published v2 arm, are found by `dialogLinkLabel`.
 * The banner's Customize expands its options in place and never opens the
 * dialog, so a bench that measures opening the dialog presses one of these,
 * as a visitor does.
 */
export const dialogLinkSelector = [
	'[data-testid="privacy-choices-link"]',
	'a[href="#inth-preferences"]',
].join(', ');

/** Dialog link labels: the policy's default and the v2 arm's own text. */
export const dialogLinkLabel = /privacy settings|your privacy choices/iu;
