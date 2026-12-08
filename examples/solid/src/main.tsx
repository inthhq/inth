// #region docs:main
import { render } from '@solidjs/web';

import { App } from './app';
import { Consent } from './consent';

const root = document.getElementById('root');
if (!root) {
	throw new Error('Missing #root element');
}
render(
	() => (
		<Consent>
			<App />
		</Consent>
	),
	root
);
// #endregion docs:main
