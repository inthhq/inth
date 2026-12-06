import { useConsent } from '@inth/react';

export const App = () => {
	const measurement = useConsent('analytics');
	return (
		<main>
			<h1>Inth with React</h1>
			<p>
				PostHog{' '}
				{measurement ? 'is allowed to load' : 'waits for measurement consent'}.
			</p>
		</main>
	);
};
