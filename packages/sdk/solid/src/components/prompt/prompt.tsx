/**
 * The stock consent banner: a Card, Banner, Pill or Drawer, rendered from
 * the policies session's envelope. It mounts the container once a first
 * layer is owed or settings are asked for, and keeps it mounted after, so
 * the page announcement and the focus return outlive the prompt.
 */
import type { Model } from '@inth/sdk/engine';
import {
	hasOptOutConfirmationHost,
	isOptOutConfirmationOpen,
	showConsentSurface,
	subscribeOptOutConfirmation,
} from '@inth/sdk/surface-actions';
import { Dynamic, isServer } from '@solidjs/web';
import {
	createEffect,
	createMemo,
	createRenderEffect,
	createSignal,
	Errored,
	onCleanup,
	Show,
} from 'solid-js';
import type { Component } from 'solid-js';

import { useConsentContext } from '../../context';
import { useModel } from '../../hooks';
import { useComponentConfig } from '../../hooks/use-component-config';
import { fromStore } from '../../utils/accessors';
import type { InlineLegalLinksProps } from '../parts/inline-legal-links';
import { CardSurface } from './card';
import { DrawerSurface } from './drawer';
import {
	DEFAULT_BANNER_MODELS,
	matchesSessionModels,
} from './models-match.model';
import { PillSurface } from './pill';
import type { PromptContainer, PromptSurfaceOptions } from './prompt.model';
import { dropStaticBanner, owesNoChoiceBanner } from './static-banner-handoff';
import { BannerSurface } from './strip';

/**
 * Props for configuring and customizing the ConsentBanner component.
 *
 * @public
 */
export interface ConsentBannerProps {
	/**
	 * When true, removes all default styling from the component
	 * @default false
	 */
	noStyle?: boolean;

	/**
	 * When true, disables the entrance/exit animations
	 * @default false
	 */
	disableAnimation?: boolean;

	/**
	 * Controls which legal links to display.
	 *
	 * - `undefined` (default): Shows all available legal links
	 * - `null`: Explicitly hides all legal links
	 * - Array of keys: Shows only the specified legal links
	 *
	 * @defaultValue undefined
	 *
	 * @remarks
	 * You must set the legal links in the InthProvider options.
	 */
	legalLinks?: InlineLegalLinksProps['links'];

	/**
	 * Which consent models this banner responds to.
	 * @default ['opt-in', 'opt-out']
	 */
	models?: Model[];

	/**
	 * Override the UI source identifier sent with consent API calls.
	 * @default 'banner'
	 */
	uiSource?: string;

	/**
	 * Show the first layer when the policy owes a choice. Set `false` when
	 * your own headless prompt asks first: the banner then shows only when a
	 * link, the trigger, a ConsentGate or `useSetActiveUI()('dialog')`
	 * reopens it.
	 * @default true
	 */
	showPrompt?: boolean;
}

/** The component that renders each container type. */
const CONTAINERS: Record<
	PromptContainer['desktop']['type'],
	Component<PromptSurfaceOptions>
> = {
	banner: BannerSurface,
	card: CardSurface,
	drawer: DrawerSurface,
	pill: PillSurface,
};

const ConsentBannerContent: Component<ConsentBannerProps> = (props) => {
	const context = useConsentContext();
	const { kernel } = context;
	const surface = context.sessionSurface;

	// The banner confirms an opt-out in its settings: the opt-out
	// confirmation (after a revocation reload, or from a one-click opt-out
	// link) reopens the banner. A standalone `OptOutConfirmation` the host
	// mounted still shows it itself.
	const adoptConfirmation = fromStore(
		(listener) => subscribeOptOutConfirmation(kernel, listener),
		() => isOptOutConfirmationOpen(kernel) && !hasOptOutConfirmationHost(kernel)
	);
	createEffect(
		() => adoptConfirmation(),
		(adopt) => {
			if (adopt) {
				showConsentSurface(kernel, 'dialog');
			}
		}
	);

	// The static banner a build put in `index.html` stands in for this
	// banner's first layer. The container replaces it as it shows
	// (`surface.tsx`); when this banner will show no choice (the session
	// settled owing none, `models` leaves the policy to another surface, or
	// `showPrompt={false}` leaves it to a headless prompt) the static one
	// goes, with any tap made on it, so it is never left in the page with
	// nothing behind it.
	const model = useModel();
	const dropsStaticBanner = createMemo(() => {
		if (props.showPrompt === false) {
			return true;
		}
		const current = context.snapshot();
		return (
			owesNoChoiceBanner(current) ||
			(current.session?.firstLayer === 'choice' &&
				!matchesSessionModels(
					props.models ?? DEFAULT_BANNER_MODELS,
					current,
					model()
				))
		);
	});
	createEffect(
		() => dropsStaticBanner(),
		(drops) => {
			if (drops) {
				dropStaticBanner();
			}
		}
	);

	const config = useComponentConfig(() => ({
		disableAnimation: props.disableAnimation,
		noStyle: props.noStyle,
	}));
	const container = createMemo(() => surface()?.layout ?? null);
	// A first layer is owed, or an opener asked for settings, which a
	// returning visitor who owes nothing can do too. Once owed, the
	// container stays.
	const owed = createMemo<boolean>((was) => {
		const current = surface();
		return (
			was === true ||
			(current !== null &&
				(current.banner !== null || context.snapshot().activeUI === 'dialog'))
		);
	});
	const shown = createMemo(() => (owed() ? container() : null));

	// The links required on every page wait for a prompt the banner owes
	// and has not put in the page yet. Those links show only once mounted,
	// so a server render has nothing to hold back, and Solid forbids
	// writing a signal during one. The effect is still created there, where
	// it takes the same hydration id as in the browser.
	const [placed, setPlaced] = createSignal(false);
	const pending = createMemo(() => shown() !== null && !placed());
	createRenderEffect(
		() => pending(),
		(isPending) => {
			if (!isServer) {
				context.setPromptPending(isPending);
			}
		}
	);
	onCleanup(() => {
		if (!isServer) {
			context.setPromptPending(false);
		}
	});

	return (
		<Show when={shown()}>
			{(resolved) => (
				<Errored
					fallback={<div>Something went wrong with the Consent Banner.</div>}
				>
					<Dynamic
						component={CONTAINERS[resolved().desktop.type]}
						container={resolved()}
						noStyle={config().noStyle}
						disableAnimation={config().disableAnimation}
						legalLinks={props.legalLinks}
						models={props.models}
						uiSource={props.uiSource}
						showPrompt={props.showPrompt}
						onPlaced={() => setPlaced(true)}
					/>
				</Errored>
			)}
		</Show>
	);
};

/**
 * The stock consent banner: a Card, Banner, Pill or Drawer, driven by the
 * policies session envelope. It shows the first layer while the policy
 * owes one, and the settings whenever a link, the trigger, a ConsentGate or
 * `useSetActiveUI()('dialog')` asks for them.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <InthProvider options={{ projectUrl: 'https://your-project.inth.app' }}>
 *   <App />
 *   <ConsentBanner />
 * </InthProvider>
 * ```
 *
 * @public
 */
export const ConsentBanner: Component<ConsentBannerProps> = (props) => (
	<ConsentBannerContent {...props} />
);
