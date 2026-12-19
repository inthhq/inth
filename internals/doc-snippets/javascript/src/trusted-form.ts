// #region docs:trusted-form-configuration title="src/consent-scripts.ts"
import { trustedForm } from '@inth/integrations/trusted-form';

export const scripts = [
	trustedForm({
		field: 'xxTrustedFormToken',
		formId: 'contact-form',
		pingField: 'xxTrustedFormPingUrl',
		sandbox: true,
	}),
];
// #endregion docs:trusted-form-configuration
