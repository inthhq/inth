// #region docs:astro-island title="src/components/consent-status.tsx"
import { getConsentClient, openDialog } from '@inth/astro/client';
import { InthProvider, useConsent } from '@inth/solid';
import { createSignal, onSettled, Show } from 'solid-js';

const MeasurementStatus = () => {
	const allowed = useConsent('analytics');
	return (
		<p>
			<span data-testid="measurement-status">
				Measurement is {allowed() ? 'allowed' : 'not allowed'}.
			</span>{' '}
			<button
				onClick={() => {
					void openDialog();
				}}
				type="button"
			>
				Change cookie settings
			</button>
		</p>
	);
};

const ConsentStatus = () => {
	// The page's consent runtime, which the Inth integration started. For a
	// visitor the banner asks to choose, it loads after the page.
	const client = getConsentClient();
	const [runtime, setRuntime] = createSignal(client?.runtime);
	onSettled(() => {
		if (!client || client.runtime) {
			return;
		}
		let active = true;
		void (async () => {
			await client.ready;
			if (active) {
				setRuntime(client.runtime);
			}
		})();
		return () => {
			active = false;
		};
	});
	return (
		<Show when={runtime()}>
			{(current) => (
				<InthProvider runtime={current()}>
					<MeasurementStatus />
				</InthProvider>
			)}
		</Show>
	);
};

export default ConsentStatus;
// #endregion docs:astro-island
