// #region docs:api-consent-status title="src/consent-status.tsx"
import { useConsent, useExplicitChoice, useSetActiveUI } from '@inth/solid';
import { Show } from 'solid-js';

export const ConsentStatus = () => {
	// What may run right now.
	const marketing = useConsent('marketing');
	// What the visitor decided, or `null` until they act.
	const choice = useExplicitChoice();
	const setActiveUI = useSetActiveUI();

	return (
		<section>
			<p>Marketing is {marketing() ? 'allowed' : 'denied'}.</p>
			<Show
				when={choice()}
				fallback={<p>You have not made a choice yet.</p>}
			>
				<p>You saved a choice.</p>
			</Show>
			<button
				type="button"
				onClick={() => setActiveUI('dialog')}
			>
				Privacy settings
			</button>
		</section>
	);
};
// #endregion docs:api-consent-status
