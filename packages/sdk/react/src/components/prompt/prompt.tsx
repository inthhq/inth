'use client';

import type {
	ConsentContainer,
	ConsentEdgeStyle,
	PresentationAction,
} from '@inth/sdk/engine';
import type * as CoreTypes from '@inth/sdk/engine';
import { importChunk } from '@inth/sdk/runtime/import-chunk';
import { EARLY_TAP_STYLE_ID } from '@inth/sdk/runtime/page-globals';
import { showConsentSurface } from '@inth/sdk/surface-actions';
import {
	Suspense,
	createContext,
	useContext,
	useEffect,
	useRef,
	useState,
} from 'react';
import type { ComponentType, FC, ReactNode } from 'react';

import { useHeadlessConsentUI } from '~/component-hooks/use-headless-consent-ui';
import type { InlineLegalLinksProps } from '~/components/shared/primitives/legal-links/inline-legal-links';
import { useSessionSurface } from '~/context/session-surface-context';
import { ignoreHostText } from '~/context/session-text';
import { useActiveUI, useResolvedPresentation } from '~/hooks';
import { useBrowserLayoutEffect } from '~/hooks/use-browser-layout-effect';
import { useComponentConfig } from '~/hooks/use-component-config';
import { useIABPolicyGuard } from '~/hooks/use-iab-policy-guard';
import {
	useHasOptOutConfirmationHost,
	useOptOutConfirmationOpen,
} from '~/hooks/use-opt-out';
import { useKernel } from '~/use-kernel';
import { createDeferredModule } from '~/utils/create-deferred-module';

import { ErrorBoundary } from './error-boundary';
import type { PromptSurfaceOptions } from './prompt-surface';

/** Loads of a container's chunk in the browser before its failure stays. */
const CONTAINER_LOADS = 3;

/**
 * Imports a container's chunk. In the browser a failed import shows a
 * banner the early-tap script hid again, and loads again a second later,
 * up to `CONTAINER_LOADS` loads: until then the banner waits on the chunk,
 * so a hydrating banner keeps the server's markup and the taps the script
 * holds, which it replays once the chunk is in. Each load calls
 * `importModule` again.
 */
const importContainer = async function importContainer<Module>(
	importModule: () => Promise<Module>,
	retryMs: number
): Promise<Module> {
	for (let load = 1; ; load += 1) {
		try {
			// oxlint-disable-next-line no-await-in-loop -- One load at a time.
			return await importModule();
		} catch (error) {
			if (typeof document === 'undefined' || load >= CONTAINER_LOADS) {
				throw error;
			}
			// Otherwise the banner stays hidden for a tap nothing replays yet.
			document.getElementById(EARLY_TAP_STYLE_ID)?.remove();
			// oxlint-disable-next-line no-await-in-loop -- Waits before the next load.
			await new Promise((resolve) => {
				setTimeout(resolve, retryMs);
			});
		}
	}
};

/**
 * One chunk per container, each with its own stylesheet, so a page
 * downloads only the container it shows. A page that never owes a choice
 * downloads none of them.
 *
 * Exported for tests.
 *
 * @internal
 */
export const deferredContainer = function deferredContainer<Module>(
	importModule: () => Promise<Module>,
	pick: (module: Module) => ComponentType<PromptSurfaceOptions>,
	retryMs = 1000
) {
	let loaded: ComponentType<PromptSurfaceOptions> | undefined;
	// A browser that keeps a failed import loads the chunk again from its
	// URL (`importChunk`), as long as that URL exports the container.
	const importAgain = () =>
		importChunk(importModule, (module) =>
			typeof pick(module) === 'function' ? module : undefined
		);
	const deferred = createDeferredModule(async () => {
		const module = await importContainer(importAgain, retryMs);
		loaded = pick(module);
		return module;
	});
	const Lazy = deferred.component(pick);
	/**
	 * Renders the container at once when its chunk is already in, such as
	 * a server-rendered banner whose chunk was preloaded before hydration,
	 * so hydration never suspends on it. The choice is made once per mount:
	 * switching later would remount the prompt.
	 */
	const Container = (props: PromptSurfaceOptions) => {
		// oxlint-disable-next-line react/hook-use-state -- Read once at mount; never set.
		const [Loaded] = useState(() => loaded);
		if (Loaded) {
			return (
				<Suspense fallback={null}>
					<Loaded {...props} />
				</Suspense>
			);
		}
		return <Lazy {...props} />;
	};
	return { Container, preload: deferred.preload };
};

// Keep lazy module filenames neutral: bundlers name chunks after them, and
// content blockers drop files named like a consent banner.
const cardContainer = deferredContainer(
	() => import('./card-surface'),
	(module) => module.CardSurface
);
const bannerContainer = deferredContainer(
	() => import('./strip'),
	(module) => module.BannerSurface
);
const drawerContainer = deferredContainer(
	() => import('./drawer-surface'),
	(module) => module.DrawerSurface
);
/**
 * Loads the code of every container (Card, Banner and Drawer).
 *
 * On the server this module starts it as it loads, but does not wait: a
 * render on a cold first request can still find a container loading. A
 * streaming render (`renderToPipeableStream`, `renderToReadableStream`, as
 * the Next.js and TanStack Start adapters use) then sends the prompt in a
 * later chunk of the same response. A synchronous one (`renderToString`)
 * cannot wait and renders no banner, so await this first.
 *
 * @example
 * ```tsx
 * import { preloadContainers } from '@inth/react/components/consent-banner';
 *
 * await preloadContainers();
 * const html = renderToString(<App />);
 * ```
 *
 * @returns Settles once every container's code is in. A failed load
 * settles too; the render then tries again.
 * @public
 */
export const preloadContainers =
	async function preloadContainers(): Promise<void> {
		await Promise.all([
			cardContainer.preload(),
			bannerContainer.preload(),
			drawerContainer.preload(),
		]);
	};

if (typeof window === 'undefined') {
	void preloadContainers();
}
const LazyCard = cardContainer.Container;
const LazyBanner = bannerContainer.Container;
const LazyDrawer = drawerContainer.Container;

/**
 * Loads the container a server-rendered banner in this document shows,
 * read from its `data-placement`. Await it before hydrating a page you
 * rendered on the server yourself: the banner then hydrates over the
 * server's markup instead of waiting for its chunk inside a hydrating
 * boundary, where an update makes React render it again on the client.
 * The deferred roots of the framework adapters do this for you.
 *
 * @returns Settles once that container's code is in, at once without a
 * server-rendered banner or on the server.
 * @public
 */
export const preloadServerContainer =
	function preloadServerContainer(): Promise<void> {
		if (typeof document === 'undefined') {
			return Promise.resolve();
		}
		const placement = document
			.querySelector<HTMLElement>('[data-testid="consent-banner-root"]')
			?.getAttribute('data-placement');
		if (!placement) {
			return Promise.resolve();
		}
		const [type] = placement.split('-');
		if (type === 'banner') {
			return bannerContainer.preload();
		}
		return type === 'drawer'
			? drawerContainer.preload()
			: cardContainer.preload();
	};

/** The component that renders each container type. @internal */
export interface PromptContainers {
	card: ComponentType<PromptSurfaceOptions>;
	banner: ComponentType<PromptSurfaceOptions>;
	drawer: ComponentType<PromptSurfaceOptions>;
}

/**
 * The containers the banner renders. Lazy by default; a render that cannot
 * wait for a chunk, such as the static banner rendered at build time,
 * provides them already loaded.
 *
 * @internal
 */
export const PromptContainersContext = createContext<PromptContainers>({
	banner: LazyBanner,
	card: LazyCard,
	drawer: LazyDrawer,
});

/**
 * Identifiers for the available buttons in the consent banner.
 * @public
 */
export type ConsentBannerButton =
	| 'reject'
	| 'accept'
	| 'customize'
	| 'dismiss'
	| 'save';

/**
 * Structure for defining the layout of buttons in the consent banner.
 * Supports nesting for grouping buttons.
 * @public
 */
export type ConsentBannerLayout = (
	| ConsentBannerButton
	| ConsentBannerButton[]
)[];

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
	 * Content to display as the banner's title
	 * @remarks Ignored under a contract-2 session, whose words all come from
	 * the policy pack; change them with the project's wording.
	 * @default undefined
	 */
	title?: ReactNode;

	/**
	 * Content to display as the banner's description
	 * @remarks Ignored under a contract-2 session, whose words all come from
	 * the policy pack; change them with the project's wording.
	 * @default undefined
	 */
	description?: ReactNode;

	/**
	 * Content to display on the reject button
	 * @remarks Required by GDPR for explicit consent rejection. Ignored under
	 * a contract-2 session, whose words all come from the policy pack.
	 * @default undefined
	 */
	rejectButtonText?: ReactNode;

	/**
	 * Content to display on the customize button
	 * @remarks Opens the options in place. Ignored under a contract-2
	 * session, whose words all come from the policy pack.
	 * @default undefined
	 */
	customizeButtonText?: ReactNode;

	/**
	 * Content to display on the accept button
	 * @remarks Ignored under a contract-2 session, whose words all come from
	 * the policy pack; change them with the project's wording.
	 * @default undefined
	 */
	acceptButtonText?: ReactNode;

	/**
	 * Content to display on the dismiss button
	 * @remarks Only rendered when the active policy requires a notice prompt.
	 * Ignored under a contract-2 session, whose words all come from the
	 * policy pack.
	 * @default undefined
	 */
	dismissButtonText?: ReactNode;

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
	 * When true, hides the attribution tag on the banner.
	 * @default false
	 */
	hideBranding?: boolean;

	/**
	 * Defines the order and grouping of the buttons. Actions the policy
	 * does not allow are dropped, and required ones restored.
	 *
	 * @defaultValue [['reject', 'accept'], 'customize']
	 */
	layout?: ConsentBannerLayout;

	/**
	 * Which consent models this banner responds to.
	 * @default ['opt-in', 'opt-out']
	 */
	models?: CoreTypes.Model[];

	/**
	 * Override the UI source identifier sent with consent API calls.
	 * @default 'banner'
	 */
	uiSource?: string;

	/**
	 * Show the first layer when the policy owes a choice. Set `false` when
	 * your own headless prompt asks first: the banner then shows only when a
	 * link, the trigger, a ConsentGate or `openDialog()` reopens it.
	 * @default true
	 */
	showPrompt?: boolean;

	/**
	 * A Card, Banner or Drawer, and where it sits. Overrides
	 * `presentation.prompt.container` and the policy's `surface.container`.
	 * Positions are logical: `start` and `end` follow the writing direction.
	 * @remarks Ignored under a contract-2 session: the project config's
	 * presentation chooses the container, through the envelope.
	 * @default { type: 'card', position: 'start' }
	 */
	container?: ConsentContainer;

	/**
	 * `inset` floats a Banner or Drawer off the viewport edges; `flush`
	 * pins it to them. A Card is always inset. Overrides
	 * `presentation.prompt.edgeStyle`.
	 * @remarks Ignored under a contract-2 session, like `container`.
	 * @default 'inset'
	 */
	edgeStyle?: ConsentEdgeStyle;

	/**
	 * Block the page until the visitor makes a choice: backdrop, scroll lock,
	 * focus trap and no outside dismissal. Overrides
	 * `presentation.prompt.blockUntilChoice`.
	 * @remarks A centred Card always blocks. A notice never does, nor a
	 * prompt under an opt-out model or a policy that forbids blocking.
	 */
	blockUntilChoice?: boolean;
}

/**
 * Contract 2: the banner's own `blockUntilChoice` goes to the session's
 * controller over the provider's `presentation.prompt`. The container and
 * edge style are the project config's, through the envelope: the
 * `container` and `edgeStyle` props do not change them (§4.3).
 */
const useSessionPresentation = function useSessionPresentation(
	own: Pick<ConsentBannerProps, 'blockUntilChoice'>
): void {
	const controller = useSessionSurface()?.controller;
	const prompt = useResolvedPresentation()?.prompt;
	const blockUntilChoice = own.blockUntilChoice ?? prompt?.blockUntilChoice;
	// Set only when the value changes: setting notifies every session surface.
	const applied = useRef<{
		controller: unknown;
		blockUntilChoice: boolean | undefined;
	} | null>(null);
	useBrowserLayoutEffect(() => {
		if (
			!controller ||
			(applied.current?.controller === controller &&
				applied.current.blockUntilChoice === blockUntilChoice)
		) {
			return;
		}
		applied.current = { blockUntilChoice, controller };
		controller.setPresentation(
			blockUntilChoice === undefined ? {} : { blockUntilChoice }
		);
	});
};

type ContainerOptions = PromptSurfaceOptions & {
	actionGroups: readonly (readonly PresentationAction[])[];
};

/**
 * Loads the prompt for the resolved container once a choice is owed, and
 * keeps it mounted after, so its exit, the page announcement and the focus
 * return outlive the prompt.
 */
const PromptContainer = (props: ContainerOptions) => {
	const containers = useContext(PromptContainersContext);
	const session = useSessionSurface();
	// A first layer is owed, or an opener asked for settings, which a
	// returning visitor who owes nothing can do too.
	const activeUI = useActiveUI();
	const due =
		session !== null && (session.banner !== null || activeUI === 'dialog');
	const [owed, setOwed] = useState(due);
	if (due && !owed) {
		setOwed(true);
	}
	if (!owed) {
		return null;
	}
	const Container = containers[props.container.desktop.type];
	return <Container {...props} />;
};

const ConsentBannerContent: FC<ConsentBannerProps> = ({
	noStyle: localNoStyle,
	disableAnimation: localDisableAnimation,
	title,
	description,
	rejectButtonText,
	customizeButtonText,
	acceptButtonText,
	dismissButtonText,
	legalLinks,
	hideBranding = false,
	layout,
	models,
	uiSource,
	container,
	edgeStyle,
	blockUntilChoice,
	showPrompt,
}) => {
	// Outside the banner's own error boundary, which would swallow it.
	useIABPolicyGuard();
	// The banner confirms an opt-out in its settings, as the dialog did: the
	// opt-out confirmation (after a revocation reload, or from a one-click
	// opt-out link) reopens the banner. A standalone `OptOutConfirmation` the
	// host mounted still shows it itself.
	const kernel = useKernel();
	const confirmationOpen = useOptOutConfirmationOpen();
	const hasStandaloneConfirmation = useHasOptOutConfirmationHost();
	const adoptConfirmation = confirmationOpen && !hasStandaloneConfirmation;
	useEffect(() => {
		if (adoptConfirmation) {
			showConsentSurface(kernel, 'dialog');
		}
	}, [adoptConfirmation, kernel]);
	const { banner } = useHeadlessConsentUI({
		prompt: { blockUntilChoice, container, edgeStyle, layout },
	});
	useSessionPresentation({ blockUntilChoice });
	if (useSessionSurface() !== null) {
		ignoreHostText('ConsentBanner', { container, edgeStyle });
	}
	const config = useComponentConfig({
		disableAnimation: localDisableAnimation,
		noStyle: localNoStyle,
	});
	return banner.container ? (
		<ErrorBoundary
			fallback={<div>Something went wrong with the Consent Banner.</div>}
		>
			<PromptContainer
				container={banner.container}
				actionGroups={banner.actionGroups}
				noStyle={config.noStyle}
				disableAnimation={config.disableAnimation}
				legalLinks={legalLinks}
				hideBranding={hideBranding}
				models={models}
				uiSource={uiSource}
				title={title}
				description={description}
				rejectButtonText={rejectButtonText}
				acceptButtonText={acceptButtonText}
				customizeButtonText={customizeButtonText}
				dismissButtonText={dismissButtonText}
				showPrompt={showPrompt}
			/>
		</ErrorBoundary>
	) : null;
};

/**
 * The stock consent banner: a Card, Banner or Drawer, driven by the policies
 * session envelope.
 *
 * @public
 */
export const ConsentBanner: FC<ConsentBannerProps> = (props) => (
	<ConsentBannerContent {...props} />
);
