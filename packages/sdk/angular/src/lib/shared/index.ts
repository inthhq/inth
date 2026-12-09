/**
 * Building blocks the stock surfaces share.
 *
 * @packageDocumentation
 * @internal
 */

export { Branding } from './branding';
export { ConsentButton } from './consent-button';
export type {
	ConsentButtonAction,
	ConsentButtonMode,
	ConsentButtonSize,
	ConsentButtonVariant,
} from './consent-button';
export { BrandMarkIcon } from './brand-mark-icon';
export { OptOutIcon } from './opt-out-icon';
export { PrivacyChoicesIcon } from './privacy-choices-icon';
export { InlineLegalLinks } from './inline-legal-links';
export type { LegalLinkSelection } from './inline-legal-links';
export { PolicyActions } from './policy-actions';
export type { PolicyActionContext } from './policy-actions';
export {
	CONSENT_SESSION,
	ConsentSession,
	provideConsentSession,
	SESSION_LAYER,
} from './consent-session';
export type { AngularConsentSession, SessionControl } from './consent-session';
export { appendControlLabel } from './required-links';
export { SESSION_BINDER, SessionBinding } from './session-binding';
