// #region docs:components-dev-tools title="src/consent-dev-tools.tsx"
import { lazy, Loading } from 'solid-js';

// Development builds only: the dynamic import keeps DevTools out of
// production bundles.
const DevTools = import.meta.env.DEV
	? lazy(() => import('@inth/solid/devtools'))
	: null;

export const ConsentDevTools = () =>
	DevTools ? (
		<Loading>
			<DevTools position="bottom-right" />
		</Loading>
	) : null;
// #endregion docs:components-dev-tools
