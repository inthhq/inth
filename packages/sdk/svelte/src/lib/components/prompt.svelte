<script lang="ts">
	import type {
		LegalLinks as LegalLinksType,
		Model,
		PromptPosition,
		PromptVariant,
	} from '@inth/sdk/engine';
	import {
		actionAppearanceFromTheme,
		resolveConsentPresentation,
	} from '@inth/sdk/engine';
	import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
	import {
		EARLY_CONSENT_TAP_SCRIPT,
		replayEarlyConsentTaps,
	} from '@inth/sdk/surface-actions';
	import {
		resolveActionLabels,
		resolvePreferenceControlLabels,
		resolvePromptCopy,
	} from '@inth/sdk/surface-state';
	import styles from '@inth/sdk/ui/styles/components/consent-banner';
	import { resolveActionAppearance } from '@inth/sdk/ui/theme';
	import { resolveStyles, toStyleAttributeValue } from '@inth/sdk/ui/utils';
	import { replayEarlyTaps } from '@inth/sdk/ui/utils/envelope-early-taps';
	import { isLocked } from '@inth/sdk/ui/utils/envelope-surface';
	import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';
	import { onMount } from 'svelte';

	import {
		bannerFocusTrap as focusTrap,
		bannerScrollLock as scrollLock,
	} from '../actions/banner-actions';
	// The banner is not a dialog primitive: it acts as a dialog only when
	// blocking, so it takes the portal, focus-trap and scroll-lock actions
	// itself. Moving to the dialog unmounts the banner, and its focus trap,
	// before the dialog mounts its own, so the two never compete.
	import { portal } from '../actions/portal';
	import { getConsentContext, getThemeContext } from '../context.svelte';
	import {
		getSessionSurface,
		refuseOverride,
		sessionControl,
		setSessionSource,
	} from '../session-binding';
	import { BANNER_SHEETS } from '../surface-styles';
	import { useBannerVisibility } from '../use-banner-visibility.svelte';
	import ConsentButton from './action-button.svelte';
	import Branding from './branding.svelte';
	import InlineLegalLinks from './inline-legal-links.svelte';
	import Overlay from './overlay.svelte';
	import PolicyActionsRenderer from './policy-actions-renderer.svelte';
	import SurfaceStyles from './surface-styles.svelte';

	type ConsentBannerButton = 'reject' | 'accept' | 'customize' | 'dismiss';
	type ConsentBannerLayout = (ConsentBannerButton | ConsentBannerButton[])[];

	let {
		noStyle: localNoStyle,
		disableAnimation: localDisableAnimation,
		scrollLock: localScrollLock,
		trapFocus: localTrapFocus,
		title,
		description,
		rejectButtonText,
		customizeButtonText,
		acceptButtonText,
		dismissButtonText,
		hideBranding = false,
		legalLinks,
		layout,
		primaryButton,
		variant,
		position,
		blocking,
		models = ['opt-in', 'opt-out', 'iab'] as Model[],
		class: className,
	}: {
		noStyle?: boolean;
		disableAnimation?: boolean;
		scrollLock?: boolean;
		trapFocus?: boolean;
		title?: string;
		description?: string;
		rejectButtonText?: string;
		customizeButtonText?: string;
		acceptButtonText?: string;
		dismissButtonText?: string;
		hideBranding?: boolean;
		legalLinks?: (keyof LegalLinksType)[] | null;
		layout?: ConsentBannerLayout;
		primaryButton?: ConsentBannerButton | ConsentBannerButton[];
		/**
		 * Shape of the prompt. Overrides the host presentation.
		 * A notice defaults to `bar`, a choice prompt to `floating`.
		 */
		variant?: PromptVariant;
		/**
		 * Where the prompt sits. Must be valid for the resolved variant;
		 * an invalid value falls back to the variant default with a
		 * development diagnostic.
		 */
		position?: PromptPosition;
		/**
		 * Backdrop, scroll lock, focus trap, and no dismissal from outside,
		 * as one value. `wall` is always blocking; a notice never is.
		 */
		blocking?: boolean;
		models?: Model[];
		class?: string;
	} = $props();

	const consent = getConsentContext();
	const theme = getThemeContext();
	setSessionSource('banner');
	const surface = getSessionSurface();
	const session = $derived(surface?.state ?? null);

	// The script that holds a tap on the server-rendered banner made before
	// hydration. The browser renders the same markup, so hydration adopts
	// it; a script the browser inserts never runs. `inthHandle` gives it the
	// page's nonce when the provider has none.
	const earlyTapMarkup = `<script data-inth-early-tap${
		theme.nonce ? ` nonce="${theme.nonce.replaceAll('"', '&quot;')}"` : ''
	}>${EARLY_CONSENT_TAP_SCRIPT}</${'script'}>`;

	// From here the banner's own handlers work: stop the script and record
	// its tap once the runtime has started, which the provider does after
	// its children mounted.
	onMount(() => {
		// Under a session a tap replays only on the banner of the envelope it was made on (§2.5 rule 2).
		if (surface) {
			return replayEarlyTaps(surface.store.controller, surface.host);
		}
		let stop: (() => void) | undefined;
		let active = true;
		queueMicrotask(() => {
			if (active) {
				stop = replayEarlyConsentTaps(consent.kernel, {
					categories: () => consent.state.consentCategories,
					started: () => consent.runtime.started,
				});
			}
		});
		return () => {
			active = false;
			stop?.();
		};
	});

	const noStyle = $derived(localNoStyle ?? theme.noStyle ?? false);
	const disableAnimation = $derived(
		localDisableAnimation ?? theme.disableAnimation ?? false
	);

	const translations = $derived(consent.state.copy);
	const textDirection = $derived(
		getTextDirection(consent.state.translations?.language)
	);

	// Contract 2: from the first time a first layer is due until the person answers it.
	const shouldShowBanner = $derived(
		session
			? session.banner !== null && consent.state.activeUI !== 'dialog'
			: consent.state.hasConsentUi &&
					consent.state.activeUI === 'banner' &&
					consent.snapshot.promptRequirement.kind !== 'none' &&
					models.includes(consent.state.model)
	);

	const visibility = useBannerVisibility(
		() => shouldShowBanner,
		() => disableAnimation
	);

	const rootStyle = $derived(
		resolveStyles(
			'consentBanner',
			theme.theme,
			{
				baseClassName: styles.root,
				className,
				noStyle,
			},
			noStyle
		)
	);

	const cardStyle = $derived(
		resolveStyles(
			'consentBannerCard',
			theme.theme,
			{ baseClassName: styles.card, noStyle },
			noStyle
		)
	);

	const headerStyle = $derived(
		resolveStyles(
			'consentBannerHeader',
			theme.theme,
			{ baseClassName: styles.header, noStyle },
			noStyle
		)
	);

	const titleStyle = $derived(
		resolveStyles(
			'consentBannerTitle',
			theme.theme,
			{ baseClassName: styles.title, noStyle },
			noStyle
		)
	);

	const descriptionStyle = $derived(
		resolveStyles(
			'consentBannerDescription',
			theme.theme,
			{ baseClassName: styles.description, noStyle },
			noStyle
		)
	);

	const footerStyle = $derived(
		resolveStyles(
			'consentBannerFooter',
			theme.theme,
			{ baseClassName: styles.footer, noStyle },
			noStyle
		)
	);

	const footerSubGroupStyle = $derived(
		resolveStyles(
			'consentBannerFooterSubGroup',
			theme.theme,
			{ noStyle },
			noStyle
		)
	);

	const rightsStyle = $derived(
		resolveStyles(
			'consentBannerRights',
			theme.theme,
			{ baseClassName: styles.rights, noStyle },
			noStyle
		)
	);

	const rightLinkStyle = $derived(
		resolveStyles(
			'consentBannerRightLink',
			theme.theme,
			{ baseClassName: styles.rightLink, noStyle },
			noStyle
		)
	);

	// A right control opens the preference center without recording a choice.
	const openPreferences = function openPreferences() {
		consent.state.setActiveUI('dialog');
	};

	const finalClassName = $derived(
		noStyle
			? rootStyle.className || ''
			: `${rootStyle.className || ''} ${visibility.isVisible ? `${styles.bannerVisible}${disableAnimation ? '' : ` ${styles.bannerEntering}`}` : styles.bannerHidden}`
	);

	const localPrimaryActions = $derived.by(() => {
		if (primaryButton === undefined) {
			return undefined;
		}
		return Array.isArray(primaryButton) ? primaryButton : [primaryButton];
	});
	const presentation = $derived(
		resolveConsentPresentation({
			actionAppearance: actionAppearanceFromTheme(theme.theme),
			// Contract 2: the envelope's container, unless the props set one.
			override: {
				blocking: blocking ?? session?.blocking,
				layout,
				position: position ?? session?.layout?.position,
				primaryActions: localPrimaryActions,
				scrollLock: localScrollLock,
				trapFocus: localTrapFocus,
				variant: variant ?? session?.layout?.variant,
			},
			policy: consent.snapshot.policyRule,
			presentation: {
				...consent.state.presentation,
				prompt: {
					scrollLock: theme.scrollLock,
					trapFocus: theme.trapFocus,
					...consent.state.presentation?.prompt,
				},
			},
			surface: 'prompt',
		})
	);
	// Contract 2: the banner's footer as it opened (§4.2, §4.3).
	const footer = $derived(session?.banner?.footer);
	const actionGroups = $derived(
		session ? (footer?.actionGroups ?? []) : presentation.actionGroups
	);
	const primaryActions = $derived(
		session ? (footer?.primaryActions ?? []) : presentation.primaryActions
	);
	const equalWeight = $derived(
		surface && footer
			? surface.parts.equalWeight(footer, theme.theme)
			: undefined
	);
	// Additional buttons that open preferences, styled as underlined text.
	const preferenceControls = $derived(presentation.preferenceControls);
	const promptKind = $derived(consent.snapshot.policyRule.prompt);
	const direction = $derived(presentation.direction);
	const shouldFillActions = $derived(presentation.shouldFillActions);
	const shouldTrapFocus = $derived(presentation.trapFocus);
	const shouldScrollLock = $derived(presentation.scrollLock);
	const resolvedVariant = $derived(presentation.variant);
	const isBlocking = $derived(presentation.blocking);
	const resolvedPosition = $derived(presentation.position);

	$effect(() => {
		if (
			typeof process === 'undefined' ||
			process.env?.NODE_ENV !== 'production'
		) {
			for (const diagnostic of presentation.diagnostics) {
				console.warn(diagnostic.message);
			}
		}
	});

	// A notice has its own copy: it informs and points at the opt-out
	// instead of asking for permission.
	// The banner's own view: delivery that ends the first layer does not change it.
	const promptCopy = $derived(
		resolvePromptCopy(
			translations,
			(session?.banner?.view.envelope ?? session?.envelope)?.firstLayer ??
				promptKind
		)
	);
	// Contract 2: a prop replaces first-layer text unless the pack locked
	// the slot (§5.3); text kept in another language gets `lang` and `dir` (§5.4).
	const bannerText = (which: 'title' | 'body', own: string | undefined) => {
		const shown = session?.banner?.[which];
		if (shown?.locked && own !== undefined) {
			refuseOverride(`firstLayer.${which}`);
			return shown.text;
		}
		return own ?? shown?.text;
	};
	const bannerLang = (which: 'title' | 'body') => {
		const shown = session?.banner?.[which];
		return shown && shown.lang !== session?.text.language
			? shown.lang
			: undefined;
	};
	const titleLang = $derived(bannerLang('title'));
	const descriptionLang = $derived(bannerLang('body'));
	const resolvedTitle = $derived(
		bannerText('title', title) ?? promptCopy.title
	);
	const resolvedDescription = $derived(
		bannerText('body', description) ?? promptCopy.description
	);
	// A description in place of unlocked notice text is code text: it delivers nothing.
	const codeBody = $derived(
		description !== undefined && session?.banner?.body?.locked !== true
	);
	const actionLabels = $derived({
		...resolveActionLabels(translations),
		...session?.labels,
	});
	const lockedAction = (action: keyof typeof actionLabels) => {
		const id = footer?.controls[action];
		const entry = session?.banner?.view.envelope.controls.find(
			(c) => c.id === id
		);
		return entry && session && isLocked(entry, session.text)
			? session.text.labelOf(entry)?.text
			: undefined;
	};
	const rightLabels = $derived(resolvePreferenceControlLabels(translations));
	// Acknowledgement records no category choice.
	const resolvedDismissText = $derived(
		lockedAction('dismiss') ?? dismissButtonText ?? actionLabels.dismiss
	);
	const resolvedRejectText = $derived(
		lockedAction('reject') ?? rejectButtonText ?? actionLabels.reject
	);
	const resolvedAcceptText = $derived(
		lockedAction('accept') ?? acceptButtonText ?? actionLabels.accept
	);
	const resolvedCustomizeText = $derived(
		lockedAction('customize') ?? customizeButtonText ?? actionLabels.customize
	);
</script>

{#if visibility.isMounted && visibility.shouldRender}
	<div use:portal>
		<!-- Inside the portal: the block must stay one node, or removing it
		     would walk from where it was to where the portal moved it. -->
		<SurfaceStyles sheets={BANNER_SHEETS} />
		{@html earlyTapMarkup}
		{#if shouldScrollLock}
			<Overlay
				{styles}
				entering={!disableAnimation}
				lateEntry={visibility.lateEntry && !disableAnimation}
				visible={visibility.isVisible}
			/>
		{/if}
		<div
			bind:this={visibility.bannerEl}
			class={finalClassName}
			style={toStyleAttributeValue(rootStyle.style)}
			dir={textDirection}
			data-variant={resolvedVariant}
			data-position={resolvedPosition}
			data-blocking={isBlocking ? 'true' : undefined}
			data-container={session?.container ?? undefined}
			data-prompt={session?.banner?.view.envelope.hash ?? promptKind}
			data-model={consent.state.model}
			data-entry={visibility.lateEntry && !disableAnimation
				? 'late'
				: undefined}
			data-testid="consent-banner-root"
			{...{ [SURFACE_ROOT_ATTRIBUTE]: 'banner' }}
			use:scrollLock={shouldScrollLock}
			use:sessionControl={{ control: 'surface', surface }}
		>
			<div class={noStyle ? '' : styles.cardShell || ''}>
				<Branding
					{hideBranding}
					{noStyle}
					surface="banner"
				/>
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<div
					class={cardStyle.className || ''}
					style={toStyleAttributeValue(cardStyle.style)}
					data-testid="consent-banner-card"
					tabindex="-1"
					role={isBlocking ? 'dialog' : 'region'}
					aria-modal={isBlocking ? 'true' : undefined}
					aria-label={resolvedTitle}
					use:focusTrap={shouldTrapFocus}
				>
					<div
						class={headerStyle.className || ''}
						style={toStyleAttributeValue(headerStyle.style)}
						data-testid="consent-banner-header"
					>
						<h2
							class={titleStyle.className || ''}
							style={toStyleAttributeValue(titleStyle.style)}
							data-testid="consent-banner-title"
							{...titleLang
								? { dir: getTextDirection(titleLang), lang: titleLang }
								: undefined}
						>
							{resolvedTitle}
						</h2>
						<!-- Contract 2: the first layer's notice text delivers its notice (§4.6). -->
						<div
							class={descriptionStyle.className || ''}
							style={toStyleAttributeValue(descriptionStyle.style)}
							data-context="banner"
							data-inth-carrier={session?.banner?.body
								? 'firstLayer'
								: undefined}
							data-testid="consent-banner-description"
							{...descriptionLang
								? {
										dir: getTextDirection(descriptionLang),
										lang: descriptionLang,
									}
								: undefined}
							use:sessionControl={{
								carrier: session?.banner?.body ? 'firstLayer' : undefined,
								code: codeBody,
								surface,
							}}
						>
							{resolvedDescription}
							<InlineLegalLinks
								links={legalLinks}
								testIdPrefix="consent-banner-legal-link"
							/>
						</div>
					</div>
					<PolicyActionsRenderer
						{actionGroups}
						{primaryActions}
						{shouldFillActions}
						{direction}
						{noStyle}
						footerClassName={footerStyle.className || ''}
						footerStyle={toStyleAttributeValue(footerStyle.style)}
						footerSubGroupClassName={footerSubGroupStyle.className || ''}
						footerSubGroupStyle={toStyleAttributeValue(
							footerSubGroupStyle.style
						)}
						footerTestId="consent-banner-footer"
						footerSubGroupTestId="consent-banner-footer-sub-group"
						groupClassName={equalWeight?.groupClass}
					>
						{#snippet leading()}
							{#if surface}
								<surface.parts.Links
									{surface}
									layer="first"
								/>
							{:else if preferenceControls.length > 0}
								<div
									class={rightsStyle.className || ''}
									style={toStyleAttributeValue(rightsStyle.style)}
									data-testid="consent-banner-rights"
								>
									{#each preferenceControls as right (right)}
										<button
											type="button"
											class={rightLinkStyle.className || ''}
											style={toStyleAttributeValue(rightLinkStyle.style)}
											data-action="right"
											data-right={right}
											data-inth-rights={consent.snapshot.policyRule.rights.join(
												' '
											)}
											data-testid={`consent-banner-right-link-${right}`}
											onclick={openPreferences}
										>
											{rightLabels[right]}
										</button>
									{/each}
								</div>
							{/if}
						{/snippet}
						{#snippet renderAction(action: string, isPrimary: boolean)}
							{#if action === 'reject'}
								<ConsentButton
									action="reject-consent"
									{...resolveActionAppearance(theme.theme, 'reject', isPrimary)}
									{...equalWeight?.shared('reject')}
									closeConsentBanner
									data-action="reject"
									data-testid="consent-banner-reject-button"
								>
									{resolvedRejectText}
								</ConsentButton>
							{:else if action === 'accept'}
								<ConsentButton
									action="accept-consent"
									{...resolveActionAppearance(theme.theme, 'accept', isPrimary)}
									{...equalWeight?.shared('accept')}
									closeConsentBanner
									data-action="accept"
									data-testid="consent-banner-accept-button"
								>
									{resolvedAcceptText}
								</ConsentButton>
							{:else if action === 'dismiss'}
								<ConsentButton
									action="dismiss-notice"
									{...resolveActionAppearance(
										theme.theme,
										'dismiss',
										isPrimary
									)}
									data-action="dismiss"
									data-testid="consent-banner-dismiss-button"
								>
									{resolvedDismissText}
								</ConsentButton>
							{:else if action === 'customize'}
								<ConsentButton
									action="open-consent-dialog"
									{...resolveActionAppearance(
										theme.theme,
										'customize',
										isPrimary
									)}
									data-action="customize"
									data-testid="consent-banner-customize-button"
								>
									{resolvedCustomizeText}
								</ConsentButton>
							{/if}
						{/snippet}
					</PolicyActionsRenderer>
				</div>
			</div>
		</div>
	</div>
{/if}
