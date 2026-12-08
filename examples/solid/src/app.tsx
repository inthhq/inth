import { useConsent } from '@inth/solid';

export const App = () => {
	const measurement = useConsent('analytics');
	return (
		<main>
			<h1>Inth with Solid</h1>
			<p>
				PostHog{' '}
				{measurement() ? 'is allowed to load' : 'waits for measurement consent'}
				.
			</p>
		</main>
	);
};
