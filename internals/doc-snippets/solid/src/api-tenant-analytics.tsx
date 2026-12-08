// #region docs:api-script-loader title="src/tenant-analytics.tsx"
import { posthog } from '@inth/integrations/posthog';
import { useScriptLoader } from '@inth/solid';
import type { JSX } from '@solidjs/web';

export const TenantAnalytics = (props: {
	children?: JSX.Element;
	projectKey: string;
}) => {
	// Registers with the provider's one loader. The script loads while
	// analytics is allowed, follows the prop, and leaves with this component.
	useScriptLoader(() => [posthog({ id: props.projectKey })]);
	return props.children;
};
// #endregion docs:api-script-loader
