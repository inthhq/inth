// #region docs:api-preference-form title="src/preference-form.tsx"
import { useConsentDraft } from '@inth/solid';
import { For, Show } from 'solid-js';

export const PreferenceForm = () => {
	const draft = useConsentDraft();

	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				void draft().save();
			}}
		>
			<For each={draft().displayedCategories}>
				{(category) => (
					<label>
						<input
							type="checkbox"
							checked={draft().values[category]}
							disabled={category === 'necessary'}
							onChange={(event) =>
								draft().set(category, event.currentTarget.checked)
							}
						/>
						{category}
					</label>
				)}
			</For>
			<Show when={draft().isStale}>
				<button
					type="button"
					onClick={() => draft().reset()}
				>
					Review again
				</button>
			</Show>
			<button
				type="submit"
				disabled={!draft().isDirty}
			>
				Save
			</button>
		</form>
	);
};
// #endregion docs:api-preference-form
