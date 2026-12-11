// #region docs:headless-banner title="src/headless-banner.tsx"
import {
	useActiveUI,
	useConsentView,
	useControl,
	useModel,
	usePromptKind,
	useText,
} from '@inth/solid';
import { For, Show } from 'solid-js';

// Only a switch has a `checked` state.
const ariaChecked = (checked: boolean | undefined) => {
	if (checked === undefined) {
		return undefined;
	}
	return checked ? 'true' : 'false';
};

const BannerControl = (props: { id: string }) => {
	const control = useControl(() => props.id);

	return (
		<Show when={control()}>
			{(bound) => (
				<button
					type="button"
					ref={bound().ref}
					role={bound().checked === undefined ? undefined : 'switch'}
					aria-checked={ariaChecked(bound().checked)}
					onClick={() => bound().press()}
				>
					{bound().label?.text}
				</button>
			)}
		</Show>
	);
};

export const HeadlessBanner = () => {
	const prompt = usePromptKind();
	const activeUI = useActiveUI();
	const model = useModel();
	const view = useConsentView();
	const title = useText('firstLayer.title');
	const body = useText('firstLayer.body');
	const controls = () =>
		view()?.controls.filter((control) => control.layer === 'first') ?? [];
	const visible = () =>
		prompt() !== 'none' &&
		// The stock banner draws the settings, so step aside while they are open.
		activeUI() !== 'dialog' &&
		// An IAB TCF policy needs `IABConsentBanner`.
		model() !== 'iab';

	return (
		<Show when={visible()}>
			<section aria-label={title()?.text}>
				<h2>{title()?.text}</h2>
				<p>{body()?.text}</p>
				<For each={controls()}>
					{(control) => <BannerControl id={control.id} />}
				</For>
			</section>
		</Show>
	);
};
// #endregion docs:headless-banner
