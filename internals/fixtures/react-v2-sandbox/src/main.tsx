import { createRoot } from 'react-dom/client';

import { App } from './app';
import { startSandbox } from './consent';
import { DEFAULT_SCENARIO, scenarioById } from './scenarios';

const root = document.getElementById('root');
if (!root) {
	throw new Error('Missing #root element');
}

const scenario =
	scenarioById(new URLSearchParams(window.location.search).get('scenario')) ??
	scenarioById(DEFAULT_SCENARIO);
if (!scenario) {
	throw new Error('No default scenario');
}

// One session per page load: switching scenarios reloads the page.
const sandbox = await startSandbox(scenario);
// For poking at from the devtools console: `__sandbox.session.has({ service: 'posthog' })`.
Object.assign(window, { __sandbox: sandbox });
createRoot(root).render(<App sandbox={sandbox} />);
