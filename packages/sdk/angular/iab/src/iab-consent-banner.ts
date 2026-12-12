import { isPlatformBrowser, NgTemplateOutlet } from '@angular/common';
import type { ComponentRef, ElementRef, Signal, Type } from '@angular/core';
import {
	afterNextRender,
	afterRenderEffect,
	ApplicationRef,
	ChangeDetectionStrategy,
	Component,
	computed,
	createComponent,
	DestroyRef,
	DOCUMENT,
	effect,
	inject,
	EnvironmentInjector,
	InjectionToken,
	Injector,
	input,
	inputBinding,
	outputBinding,
	PendingTasks,
	PLATFORM_ID,
	signal,
	untracked,
	viewChild,
	ViewContainerRef,
} from '@angular/core';
import {
	ConsentManager,
	ConsentSession,
	ConsentStyles,
	ConsentTheme,
	ɵregisterDialogWarmer as registerDialogWarmer,
	SURFACE_SCOPES,
	ɵbannerVisibility as bannerVisibility,
	ɵBrandMarkIcon as BrandMarkIcon,
	ɵfocusBlocking as focusBlocking,
	ɵNoStyleScope as NoStyleScope,
	ɵresolveNoStyle as resolveNoStyle,
	ɵuniqueId as uniqueId,
	ɵwhenPageIdle as whenPageIdle,
	ɵoptionalBooleanAttribute as optionalBooleanAttribute,
} from '@inth/angular';
import { resolveConsentPresentation, resolveLayout } from '@inth/sdk/engine';
import type {
	ActiveUI,
	ConsentContainer,
	ConsentEdgeStyle,
	ConsentPresentation,
	ResolvedConsentLayout,
} from '@inth/sdk/engine';
import { resolveIABBannerSummary } from '@inth/sdk/iab-support';
import { resolveIABBannerCopy } from '@inth/sdk/iab/headless';
import { importChunk } from '@inth/sdk/runtime/import-chunk';
import { PHONE_LAYOUT_QUERY, resolveIABCopy } from '@inth/sdk/surface-state';
import {
	attachPageBlock,
	attachTopLayerTrap,
	deepActiveElement,
	focusExpandedPanel,
	readFocusModality,
	restoreFocus,
} from '@inth/sdk/ui/primitives/surface';
import type { FocusModality } from '@inth/sdk/ui/primitives/surface';
import buttonStyles from '@inth/sdk/ui/styles/components/button';
import bannerPresentation from '@inth/sdk/ui/styles/components/consent-banner';
import cardPresentation from '@inth/sdk/ui/styles/components/consent-card';
import drawerPresentation from '@inth/sdk/ui/styles/components/consent-drawer';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import iabStyles from '@inth/sdk/ui/styles/components/iab-surface';
import { resolveActionAppearance } from '@inth/sdk/ui/theme';
import {
	brandingTagHiddenText,
	getTextDirection,
	resolveBrandingTag,
	resolveStyles,
	toStyleAttributeValue,
} from '@inth/sdk/ui/utils';
import type { SurfaceLayout } from '@inth/sdk/ui/utils/envelope-surface';

import { CloseIcon } from './close-icon';
import type { IABFoldingBody, IABPreferenceTab } from './iab-dialog-body';
import { IAB_CONTAINER_SHEETS } from './iab-first-paint-sheets';
import { saveSessionIABSurface } from './save-session-iab';

export type { IABPreferenceTab } from './iab-dialog-body';

type IABBannerSummary = ReturnType<typeof resolveIABBannerSummary>;
type IABContainerType = keyof typeof IAB_CONTAINER_SHEETS;
type IABActionButton = 'reject' | 'accept' | 'customize' | 'save';

/** A button on the IAB banner. */
export type IABBannerButton = 'reject' | 'accept' | 'customize';

const CONTAINER_PRESENTATION: Record<
	IABContainerType,
	Readonly<Record<string, string>>
> = {
	banner: bannerPresentation as Readonly<Record<string, string>>,
	card: cardPresentation as Readonly<Record<string, string>>,
	drawer: drawerPresentation as Readonly<Record<string, string>>,
};

const RETURN_TARGETS = [
	'[data-testid="privacy-choices-link"]',
	'[data-testid="consent-dialog-trigger"]',
];

/**
 * Loads the expanded IAB tabs body, a chunk of its own. Each call imports the
 * chunk again so retries recover after a failed download (`importChunk`).
 * Provide another to test a failed load.
 *
 * @internal
 */
export const IAB_CONSENT_FOLDING_BODY = new InjectionToken<
	() => Promise<Type<IABFoldingBody>>
>('INTH_IAB_CONSENT_FOLDING_BODY', {
	factory: () => () =>
		importChunk(
			() => import('./iab-dialog-body'),
			(module) =>
				typeof module.IABFoldingBody === 'function'
					? module.IABFoldingBody
					: undefined
		),
});

const injectIABPhoneLayout = function injectIABPhoneLayout(): Signal<boolean> {
	if (!isPlatformBrowser(inject(PLATFORM_ID))) {
		return signal(false).asReadonly();
	}
	if (typeof window.matchMedia !== 'function') {
		return signal(false).asReadonly();
	}
	const query = window.matchMedia(PHONE_LAYOUT_QUERY);
	const phone = signal(query.matches);
	const sync = () => phone.set(query.matches);
	query.addEventListener('change', sync);
	inject(DestroyRef).onDestroy(() => {
		query.removeEventListener('change', sync);
	});
	return phone.asReadonly();
};

const resolveBaseBannerLayout = function resolveBaseBannerLayout({
	blockUntilChoice,
	container,
	edgeStyle,
	legacyBlocking,
	phone,
	presentation,
	sessionLayout,
}: {
	blockUntilChoice: boolean | undefined;
	container: ConsentContainer | undefined;
	edgeStyle: ConsentEdgeStyle | undefined;
	legacyBlocking: boolean;
	phone: boolean;
	presentation: ConsentPresentation | undefined;
	sessionLayout: SurfaceLayout | null;
}): ResolvedConsentLayout & { type: IABContainerType } {
	const hasExplicitContainer =
		container !== undefined || edgeStyle !== undefined;
	if (sessionLayout && !hasExplicitContainer) {
		const picked = phone ? sessionLayout.phone : sessionLayout.desktop;
		if (picked.type !== 'pill') {
			return picked as ResolvedConsentLayout & { type: IABContainerType };
		}
		return resolveLayout({
			blockUntilChoice: picked.blocking,
			container: {
				edge: picked.placement === 'pill-top' ? 'top' : 'bottom',
				type: 'banner',
			},
			edgeStyle: 'inset',
			model: 'iab',
			prompt: 'choice',
			viewport: phone ? 'phone' : 'desktop',
		}) as ResolvedConsentLayout & { type: IABContainerType };
	}
	return resolveLayout({
		blockUntilChoice:
			blockUntilChoice ??
			presentation?.prompt?.blockUntilChoice ??
			legacyBlocking,
		container: container ?? presentation?.prompt?.container,
		edgeStyle: edgeStyle ?? presentation?.prompt?.edgeStyle,
		model: 'iab',
		prompt: 'choice',
		viewport: phone ? 'phone' : 'desktop',
	}) as ResolvedConsentLayout & { type: IABContainerType };
};

const resolveBannerLayout = function resolveBannerLayout(
	layoutInput: Parameters<typeof resolveBaseBannerLayout>[0]
): ResolvedConsentLayout & { type: IABContainerType } {
	const base = resolveBaseBannerLayout(layoutInput);
	const explicitPresentationBlocking =
		layoutInput.presentation?.prompt?.blockUntilChoice;
	let blocking: boolean;
	if (explicitPresentationBlocking === undefined) {
		blocking =
			layoutInput.blockUntilChoice === undefined
				? base.blocking || layoutInput.legacyBlocking
				: layoutInput.blockUntilChoice || base.placement === 'card-center';
	} else {
		blocking = explicitPresentationBlocking;
	}
	return blocking === base.blocking ? base : { ...base, blocking };
};

/**
 * The IAB TCF 2.4 folding consent surface: handles both the first-layer banner
 * (`activeUI === 'banner'`) and reopened preferences (`activeUI === 'dialog'`).
 *
 * Uses the same Card, Banner and Drawer shell as `<inth-consent-banner>` and
 * unfolds the Purposes and Vendors preference centre in place. The expanded
 * tabs body loads lazily in its own chunk when expanded, warmed on hover/focus
 * or prefetched during idle time after page load.
 *
 * @example
 * ```html
 * <inth-iab-consent-banner />
 * ```
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { '[style.display]': "'contents'" },
	imports: [BrandMarkIcon, CloseIcon, NgTemplateOutlet],
	providers: [NoStyleScope],
	selector: 'inth-iab-consent-banner',
	template: `
		@if (shouldShow()) {
			@let iabT = translations();
			<div
				#root
				[attr.class]="rootClassName()"
				[style]="rootStyle()"
				[attr.data-animation]="resolvedDisableAnimation() ? 'off' : null"
				[attr.data-blocking]="effectiveBlocking() ? 'true' : null"
				[attr.data-close]="showClose() ? 'true' : null"
				[attr.data-edge-style]="layout().edgeStyle"
				[attr.data-entry]="
					visibility.lateEntry() && !resolvedDisableAnimation() ? 'late' : null
				"
				[attr.data-expanded]="expanded() ? 'true' : null"
				[attr.data-flow]="layout().flow"
				data-inth-streamed=""
				[attr.data-placement]="layout().placement"
				[attr.data-reopened]="isReopened() ? 'true' : null"
				data-state="open"
				data-testid="iab-consent-banner-root"
				[attr.data-inth-surface]="isReopened() ? 'dialog' : 'banner'"
				[attr.dir]="textDirection()"
				tabindex="-1"
			>
				@if (effectiveBlocking()) {
					<div
						aria-hidden="true"
						[attr.class]="overlayStyle().className || null"
						[style]="toStyle(overlayStyle().style)"
						data-testid="iab-consent-banner-overlay"
					></div>
				}

				<div
					#shell
					[attr.aria-describedby]="
						isReopened() || effectiveBlocking() ? ids.description : null
					"
					[attr.aria-labelledby]="
						isReopened() || effectiveBlocking() ? ids.title : null
					"
					[attr.aria-modal]="effectiveBlocking() ? 'true' : null"
					[attr.class]="
						cx(surfaceStyles.shell, containerStyles().shell, iabStyles.shell)
					"
					[attr.role]="isReopened() || effectiveBlocking() ? 'dialog' : null"
					data-testid="iab-consent-banner-shell"
				>
					<ng-container [ngTemplateOutlet]="tagTemplate" />

					<section
						#card
						[attr.aria-labelledby]="
							isReopened() || effectiveBlocking() ? null : ids.title
						"
						[attr.class]="cardStyle().className || null"
						[style]="toStyle(cardStyle().style)"
						data-testid="iab-consent-banner-card"
						[attr.role]="isReopened() || effectiveBlocking() ? null : 'region'"
						tabindex="-1"
					>
						<div
							[attr.class]="headerStyle().className || null"
							[style]="toStyle(headerStyle().style)"
							data-testid="iab-consent-banner-header"
						>
							<div [attr.class]="cx(iabStyles.titleRow)">
								<h2
									[attr.class]="cx(surfaceStyles.title)"
									[attr.id]="ids.title"
								>
									{{ iabT.banner.title }}
								</h2>
							</div>

							<p
								[attr.class]="cx(surfaceStyles.description)"
								[attr.id]="ids.description"
							>
								{{ bannerCopy().descriptionBefore
								}}<button
									type="button"
									[attr.class]="cx(iabStyles.inlineLink)"
									data-testid="iab-consent-banner-partners-link"
									(click)="openFold('vendors', $event)"
									(focus)="warm()"
									(pointerenter)="warm()"
								>
									{{ bannerCopy().partnersLink }}</button
								>{{ bannerCopy().descriptionAfter }}
							</p>

							<div
								[attr.class]="cx(iabStyles.previewWrap)"
								[attr.inert]="expanded() ? '' : null"
							>
								<div [attr.class]="cx(iabStyles.previewInner)">
									<ul [attr.class]="cx(iabStyles.purposeChips)">
										@for (name of summary().displayItems; track name) {
											<li [attr.class]="cx(iabStyles.purposeChip)">
												{{ name }}
											</li>
										}
										@if (summary().remainingCount > 0) {
											<li>
												<button
													type="button"
													[attr.class]="cx(iabStyles.moreChip)"
													(click)="openFold('purposes', $event)"
													(focus)="warm()"
													(pointerenter)="warm()"
												>
													+{{ summary().remainingCount }} more
												</button>
											</li>
										}
									</ul>
									<p [attr.class]="cx(iabStyles.legalNote)">
										{{ iabT.banner.legitimateInterestNotice }}
										{{ iabT.banner.scopeServiceSpecific }}
									</p>
								</div>
							</div>

							@if (showClose()) {
								<button
									type="button"
									[attr.aria-label]="coreTranslations().common.close"
									[attr.class]="cx(surfaceStyles.close)"
									data-testid="iab-consent-banner-close-button"
									(click)="close()"
								>
									<svg
										inth-close-icon
										[style.height]="'1rem'"
										[style.width]="'1rem'"
										aria-hidden="true"
									></svg>
								</button>
							}
						</div>

						@if (allInOne()) {
							<div
								#panel
								[attr.class]="cx(containerStyles().body)"
								data-testid="iab-consent-banner-expand-panel"
								[attr.id]="ids.panel"
							>
								<ng-container #foldingBody />
								<ng-container [ngTemplateOutlet]="loadErrorTemplate" />
							</div>
						} @else {
							<div
								#panel
								[attr.class]="cx(expandStyles.panel)"
								[attr.data-open]="expanded() ? 'true' : 'false'"
								data-testid="iab-consent-banner-expand-panel"
								[attr.id]="ids.panel"
								tabindex="-1"
								[attr.inert]="expanded() ? null : ''"
							>
								<div [attr.class]="cx(expandStyles.inner)">
									<ng-container #foldingBody />
									<ng-container [ngTemplateOutlet]="loadErrorTemplate" />
								</div>
							</div>
						}

						<div
							[attr.class]="footerStyle().className || null"
							[style]="toStyle(footerStyle().style)"
							data-testid="iab-consent-banner-footer"
						>
							<!-- Customize comes first, as on the standard banner, with
							     Reject and Accept together at the far end. With the
							     options open, Save takes the end instead. -->
							@if (!expanded()) {
								<button
									type="button"
									[attr.aria-controls]="ids.panel"
									[attr.aria-expanded]="expanded() ? 'true' : 'false'"
									[attr.class]="cx(buttonStyles.button)"
									[attr.data-mode]="buttonMode('customize')"
									data-size="small"
									[attr.data-variant]="buttonVariant('customize')"
									data-action="customize"
									data-testid="iab-consent-banner-customize-button"
									(click)="openFold(initialTab() ?? 'purposes', $event)"
									(focus)="warm()"
									(pointerenter)="warm()"
								>
									{{ iabT.common.customize }}
								</button>
							}

							<div [attr.class]="cx(surfaceStyles.actionGroup)">
								<button
									type="button"
									[attr.class]="cx(buttonStyles.button)"
									[attr.data-mode]="buttonMode('reject')"
									data-size="small"
									[attr.data-variant]="buttonVariant('reject')"
									data-action="reject"
									data-testid="iab-consent-banner-reject-button"
									[disabled]="!summary().isReady"
									(click)="rejectAll()"
								>
									{{ iabT.common.rejectAll }}
								</button>
								<button
									type="button"
									[attr.class]="cx(buttonStyles.button)"
									[attr.data-mode]="buttonMode('accept')"
									data-size="small"
									[attr.data-variant]="buttonVariant('accept')"
									data-action="accept"
									data-testid="iab-consent-banner-accept-button"
									[disabled]="!summary().isReady"
									(click)="acceptAll()"
								>
									{{ iabT.common.acceptAll }}
								</button>
							</div>

							@if (expanded()) {
								<button
									type="button"
									[attr.class]="cx(buttonStyles.button)"
									[attr.data-mode]="buttonMode('save')"
									data-size="small"
									[attr.data-variant]="buttonVariant('save')"
									data-action="save"
									data-testid="iab-consent-dialog-save-button"
									[disabled]="!summary().isReady"
									(click)="saveSettings()"
								>
									{{ iabT.common.saveSettings }}
								</button>
							}
						</div>
					</section>
				</div>
				<span
					data-inth-stream-end=""
					hidden
				></span>
			</div>
		}

		<ng-template #loadErrorTemplate>
			@if (loadFailed()) {
				<div
					[attr.class]="cx(iabStyles.loadingState)"
					data-testid="iab-folding-panel-error"
					role="alert"
				>
					<span>{{ translations().common.loadError }}</span>
					<button
						type="button"
						[attr.class]="cx(buttonStyles.button)"
						data-mode="stroke"
						data-size="small"
						data-variant="neutral"
						data-testid="iab-folding-panel-retry"
						(click)="retryLoad()"
					>
						{{ translations().common.retry }}
					</button>
				</div>
			}
		</ng-template>

		<ng-template #tagTemplate>
			@if (tag(); as tag) {
				<a
					[attr.class]="tagClass()"
					[attr.dir]="tagDir()"
					[attr.href]="tag.href"
					target="_blank"
					rel="noreferrer"
					><span>{{ coreTranslations().common.securedBy }}</span
					><svg
						inth-brand-mark-icon
						[mark]="tag.brand === 'inth' ? 'inth' : 'c15t'"
						[attr.class]="surfaceStyles.tagMark"
					></svg
					><span [attr.class]="surfaceStyles.visuallyHidden">{{
						tagHiddenText(tag.brand, coreTranslations().common.opensInNewTab)
					}}</span></a
				>
			}
		</ng-template>
	`,
})
export class IABConsentBanner {
	readonly #consent = inject(ConsentManager);
	readonly #theme = inject(ConsentTheme);
	readonly #styles = inject(ConsentStyles);
	readonly #session = inject(ConsentSession, { optional: true });
	readonly #document = inject(DOCUMENT);
	readonly #browser = isPlatformBrowser(inject(PLATFORM_ID));
	readonly #loadBody = inject(IAB_CONSENT_FOLDING_BODY);
	readonly #pendingTasks = inject(PendingTasks);
	readonly #phone = injectIABPhoneLayout();

	/** Drop the stock classes. Defaults to the provider's `noStyle`. */
	readonly noStyle = input<boolean | undefined, unknown>(undefined, {
		transform: optionalBooleanAttribute,
	});
	/**
	 * Skip enter and exit motion. Defaults to the provider's
	 * `disableAnimation`, which follows `prefers-reduced-motion`.
	 */
	readonly disableAnimation = input<boolean | undefined, unknown>(undefined, {
		transform: optionalBooleanAttribute,
	});
	/**
	 * Lock page scrolling while the banner shows. Overrides the provider's
	 * option; the policy's presentation can still make the banner blocking.
	 */
	readonly scrollLock = input<boolean | undefined, unknown>(undefined, {
		transform: optionalBooleanAttribute,
	});
	/** Trap focus in the banner. Overrides the provider's option. */
	readonly trapFocus = input<boolean | undefined, unknown>(undefined, {
		transform: optionalBooleanAttribute,
	});
	/** The button drawn as the primary action on Layer 1. */
	readonly primaryButton = input<IABBannerButton>('customize');
	/** Extra class for the banner root. */
	readonly rootClass = input<string | undefined>(undefined);
	/** Container shape and placement (Card, Banner or Drawer). */
	readonly container = input<ConsentContainer | undefined>(undefined);
	/** `inset` floats a Banner or Drawer off viewport edges; `flush` pins it. */
	readonly edgeStyle = input<ConsentEdgeStyle | undefined>(undefined);
	/** Block the page until the visitor makes a choice. */
	readonly blockUntilChoice = input<boolean | undefined, unknown>(undefined, {
		transform: optionalBooleanAttribute,
	});
	/** Optional initial tab when expanded. */
	readonly initialTab = input<IABPreferenceTab | undefined>(undefined);

	/** @internal */
	protected readonly surfaceStyles = surfaceStyles;
	/** @internal */
	protected readonly tagHiddenText = brandingTagHiddenText;
	/** @internal */
	protected readonly expandStyles = expandStyles;
	/** @internal */
	protected readonly iabStyles = iabStyles;
	/** @internal */
	protected readonly buttonStyles = buttonStyles;

	/** @internal */
	protected readonly idPrefix = uniqueId('inth-iab');
	/** @internal */
	protected readonly ids = {
		description: `${this.idPrefix}-description`,
		panel: `${this.idPrefix}-panel`,
		title: `${this.idPrefix}-title`,
	};

	private readonly root = viewChild<ElementRef<HTMLElement>>('root');
	private readonly shell = viewChild<ElementRef<HTMLElement>>('shell');
	private readonly card = viewChild<ElementRef<HTMLElement>>('card');
	private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
	private readonly foldingBody = viewChild('foldingBody', {
		read: ViewContainerRef,
	});

	/** @internal */
	protected readonly resolvedNoStyle = resolveNoStyle(this.noStyle);
	/** @internal */
	protected readonly resolvedDisableAnimation = computed(
		() => this.disableAnimation() ?? this.#theme.disableAnimation()
	);
	readonly #iab = this.#consent.iab;
	readonly #applies = computed(
		() => this.#consent.isIABPolicy() && this.#iab()?.config.enabled === true
	);
	readonly #asksAgain = computed(() => this.#iab()?.askAgain === true);
	/** @internal */
	protected readonly isReopened = computed(
		() => this.#consent.activeUI() === 'dialog'
	);
	/** @internal */
	protected readonly summary: Signal<IABBannerSummary> = computed(() =>
		resolveIABBannerSummary(this.#iab(), { maxItems: Number.POSITIVE_INFINITY })
	);
	/** @internal */
	protected readonly shouldShow = computed(
		() =>
			this.#consent.hasConsentUI() &&
			this.#applies() &&
			((this.#consent.activeUI() === 'banner' &&
				this.summary().isReady &&
				(this.#consent.firstLayer() === 'choice' || this.#asksAgain())) ||
				this.isReopened())
	);
	/** @internal */
	protected readonly visibility = bannerVisibility(() => this.shouldShow());

	/** @internal */
	protected readonly layout = computed(() => {
		const pres = this.#consent.presentation();
		const legacyBlocking =
			focusBlocking(
				'prompt',
				pres,
				{ scrollLock: this.scrollLock(), trapFocus: this.trapFocus() },
				{
					scrollLock: this.#theme.scrollLock(),
					trapFocus: this.#theme.trapFocus(),
				}
			) ?? false;
		return resolveBannerLayout({
			blockUntilChoice: this.blockUntilChoice(),
			container: this.container(),
			edgeStyle: this.edgeStyle(),
			legacyBlocking,
			phone: this.#phone(),
			presentation: pres,
			sessionLayout: this.#session?.state().layout ?? null,
		});
	});

	readonly #policyDialog = computed(() => {
		const pres = this.#consent.presentation();
		const legacyDialogBlocking = focusBlocking(
			'preferences',
			pres,
			{ scrollLock: this.scrollLock(), trapFocus: this.trapFocus() },
			{
				scrollLock: this.#theme.scrollLock(),
				trapFocus: this.#theme.trapFocus(),
			}
		);
		return resolveConsentPresentation({
			override: {
				blocking: legacyDialogBlocking,
			},
			policy: this.#consent.snapshot().policyRule,
			presentation: pres,
			surface: 'preferences',
		});
	});

	/** @internal */
	protected readonly effectiveBlocking = computed(() =>
		this.isReopened() ? this.#policyDialog().blocking : this.layout().blocking
	);

	/** @internal */
	protected readonly containerStyles = computed(
		() => CONTAINER_PRESENTATION[this.layout().type]
	);
	/** @internal */
	protected readonly gutterClass = computed(() => this.containerStyles().head);
	/** @internal */
	protected readonly allInOne = computed(
		() => this.layout().flow === 'all-in-one'
	);
	readonly #expandedInBanner = signal(false);
	readonly #selectedTab = signal<IABPreferenceTab | null>(null);
	/** @internal */
	protected readonly expanded = computed(
		() => this.allInOne() || this.isReopened() || this.#expandedInBanner()
	);
	/** @internal */
	protected readonly activeTab = computed<IABPreferenceTab>(() => {
		const selected = this.#selectedTab();
		if (selected) {
			return selected;
		}
		if (this.isReopened()) {
			return (
				this.#consent.ɵexplicitIabTab() ??
				this.initialTab() ??
				this.#iab()?.preferenceCenterTab ??
				'purposes'
			);
		}
		return this.initialTab() ?? 'purposes';
	});

	readonly #sessionClose = computed(() =>
		Boolean(this.#session?.state().banner?.close)
	);
	/** @internal */
	protected readonly showClose = computed(
		() => this.isReopened() || this.#sessionClose()
	);

	/** @internal */
	protected readonly coreTranslations = this.#consent.copy;
	/** @internal */
	protected readonly translations = computed(() =>
		resolveIABCopy(this.#consent.copy())
	);
	/** @internal */
	protected readonly bannerCopy = computed(() =>
		resolveIABBannerCopy(this.translations(), this.summary())
	);
	/** @internal */
	protected readonly textDirection = computed(() => {
		const wording = this.#consent.wording() as { language?: string } | null;
		return getTextDirection(
			wording?.language ??
				this.#consent.overrides().language ??
				this.#consent.options().i18n?.locale ??
				this.#consent.translations()?.language
		);
	});

	readonly #hostname = signal<string | undefined>(undefined);
	/** @internal */
	protected readonly tag = computed(() =>
		resolveBrandingTag({
			branding: this.#consent.branding(),
			hostname: this.#hostname(),
		})
	);
	/** @internal */
	protected readonly tagClass = computed(() =>
		[surfaceStyles.tag, this.containerStyles().tag].filter(Boolean).join(' ')
	);
	/** @internal */
	protected readonly tagDir = computed(() => {
		const rawSecuredBy = (
			this.#consent.translations()?.translations as
				| { common?: { securedBy?: string } }
				| undefined
		)?.common?.securedBy;
		return rawSecuredBy
			? getTextDirection(this.#consent.translations()?.language)
			: 'ltr';
	});

	readonly #rootStyle = computed(() =>
		resolveStyles(
			'iabConsentBanner',
			this.#theme.theme(),
			{
				baseClassName: [
					surfaceStyles.root,
					this.containerStyles().root,
					iabStyles.root,
				],
				className: this.rootClass(),
				noStyle: this.resolvedNoStyle(),
			},
			this.resolvedNoStyle()
		)
	);
	/** @internal */
	protected readonly rootClassName = computed(
		() => this.#rootStyle().className || null
	);
	/** @internal */
	protected readonly rootStyle = computed(
		() => toStyleAttributeValue(this.#rootStyle().style) ?? null
	);
	/** @internal */
	protected readonly overlayStyle = computed(() =>
		resolveStyles(
			'iabConsentBannerOverlay',
			this.#theme.theme(),
			{ baseClassName: surfaceStyles.scrim, noStyle: this.resolvedNoStyle() },
			this.resolvedNoStyle()
		)
	);
	/** @internal */
	protected readonly cardStyle = computed(() =>
		resolveStyles(
			'iabConsentBannerCard',
			this.#theme.theme(),
			{
				baseClassName: [surfaceStyles.card, this.containerStyles().card],
				noStyle: this.resolvedNoStyle(),
			},
			this.resolvedNoStyle()
		)
	);
	/** @internal */
	protected readonly headerStyle = computed(() =>
		resolveStyles(
			'iabConsentBannerHeader',
			this.#theme.theme(),
			{
				baseClassName: [surfaceStyles.head, this.containerStyles().head],
				noStyle: this.resolvedNoStyle(),
			},
			this.resolvedNoStyle()
		)
	);
	/** @internal */
	protected readonly footerStyle = computed(() =>
		resolveStyles(
			'iabConsentBannerFooter',
			this.#theme.theme(),
			{
				baseClassName: [surfaceStyles.footer, this.containerStyles().footer],
				noStyle: this.resolvedNoStyle(),
			},
			this.resolvedNoStyle()
		)
	);

	readonly #bodyType = signal<Type<IABFoldingBody> | null>(null);
	readonly #bodyReady = signal(false);
	/** @internal */
	protected readonly loadFailed = signal(false);
	#loading = false;
	#created: ComponentRef<IABFoldingBody> | undefined;
	readonly #injector = inject(Injector);
	readonly #environmentInjector = inject(EnvironmentInjector);
	readonly #appRef = inject(ApplicationRef);
	#attachedOutlet: ViewContainerRef | undefined;
	#settingsOpener: Element | null = null;
	#wasReopened = false;
	#pendingPanelFocus: FocusModality | null = null;
	#pendingExpandFocus = false;

	constructor() {
		effect(() => {
			if (!this.shouldShow()) {
				return;
			}
			if (this.resolvedNoStyle()) {
				if (this.tag() !== null) {
					this.#styles.ensureBranding();
				}
				return;
			}
			this.#styles.ensure(
				IAB_CONTAINER_SHEETS[this.layout().type],
				false,
				SURFACE_SCOPES.iabBanner
			);
		});

		afterNextRender(() => {
			this.#hostname.set(window.location.hostname);
		});

		if (!this.#browser) {
			return;
		}

		inject(DestroyRef).onDestroy(() => this.#detach());

		// Track activeUI transitions directly on the kernel so we record the
		// opener element before Angular unmounts it.
		let lastUI: ActiveUI = untracked(this.#consent.activeUI);
		effect((onCleanup) => {
			const kernel = this.#consent.kernel();
			onCleanup(
				kernel.subscribe((snapshot) => {
					const ui = (snapshot.activeUI ?? 'none') as ActiveUI;
					if (ui === lastUI) {
						return;
					}
					lastUI = ui;
					if (ui === 'dialog') {
						this.#selectedTab.set(null);
						const active = deepActiveElement(this.#document);
						if (
							active instanceof HTMLElement &&
							active !== this.#document.body &&
							active !== this.#document.documentElement
						) {
							this.#settingsOpener = active;
						}
						this.#pendingPanelFocus = readFocusModality(
							undefined,
							this.#document
						);
					}
				})
			);
		});

		// Reset in-banner folding when the banner closes.
		effect(() => {
			if (!this.shouldShow()) {
				untracked(() => {
					this.#expandedInBanner.set(false);
					this.#selectedTab.set(null);
				});
			}
		});

		// A fold or a close clears a failed load; the next open loads again.
		effect(() => {
			if (!(this.shouldShow() && this.expanded())) {
				this.loadFailed.set(false);
			}
		});

		// Load the folding tabs body when expanded or reopened.
		effect(() => {
			if (this.shouldShow() && this.expanded()) {
				untracked(() => {
					void this.#load();
				});
			}
		});

		// Attach or re-attach the lazy folding body whenever its outlet mounts.
		effect(() => {
			const outlet = this.foldingBody();
			const type = this.#bodyType();
			const expanded = this.expanded();
			if (!outlet) {
				untracked(() => this.#detach());
				return;
			}
			if (type && expanded && this.#attachedOutlet !== outlet) {
				untracked(() => this.#attach(outlet, type));
			}
		});

		// Warm-ups (hovering Preferences links, Customize, partners link) load the
		// folding body chunk when an IAB policy applies, retrying after failures.
		inject(DestroyRef).onDestroy(
			registerDialogWarmer(() => {
				if (untracked(this.#applies)) {
					void this.#load();
				}
			})
		);

		// Idle prefetch after page load, only under an IAB policy.
		effect((onCleanup) => {
			if (
				this.#applies() &&
				(this.#theme.preloadDialog() ?? 'idle') === 'idle'
			) {
				onCleanup(
					whenPageIdle(() => {
						void this.#load();
					})
				);
			}
		});

		this.#followBlocking();
		this.#followEscape();
		this.#followReopenedFocus();
		this.#followFocus();
	}

	async #load(): Promise<void> {
		if (this.#loading || untracked(this.#bodyType)) {
			return;
		}
		this.#loading = true;
		this.loadFailed.set(false);
		const done = this.#pendingTasks.add();
		try {
			const type = await this.#loadBody();
			this.#bodyType.set(type);
			const outlet = untracked(this.foldingBody);
			if (outlet && untracked(this.expanded)) {
				this.#attach(outlet, type);
			}
		} catch {
			// A failed prefetch says nothing: the visitor has not asked for the
			// panel yet, and opening it loads again.
			if (untracked(this.shouldShow) && untracked(this.expanded)) {
				this.loadFailed.set(true);
			}
		} finally {
			this.#loading = false;
			done();
		}
	}

	/**
	 * Create the folding body and stamp its markup into the panel.
	 *
	 * The body is created on its own, outside the page, and its `content`
	 * template is rendered at the outlet. The panel then holds the tab bar
	 * and scroll area directly, as React's does, instead of under an
	 * `<inth-iab-folding-body>` element.
	 */
	#attach(outlet: ViewContainerRef, type: Type<IABFoldingBody>): void {
		if (this.#attachedOutlet === outlet && this.#created) {
			return;
		}
		this.#detach();
		outlet.clear();
		this.#attachedOutlet = outlet;
		const body = createComponent(type, {
			bindings: [
				inputBinding('activeTab', this.activeTab),
				outputBinding<IABPreferenceTab>('activeTabChange', (tab) =>
					this.selectTab(tab)
				),
				inputBinding('noStyle', this.resolvedNoStyle),
				inputBinding('gutterClass', this.gutterClass),
			],
			elementInjector: this.#injector,
			environmentInjector: this.#environmentInjector,
		});
		this.#created = body;
		this.#appRef.attachView(body.hostView);
		body.changeDetectorRef.detectChanges();
		outlet.createEmbeddedView(body.instance.content());
		this.#bodyReady.set(true);
	}

	/**
	 * Destroy the folding body. Its markup in the outlet goes with it; an
	 * outlet that left the page has already dropped it.
	 */
	#detach(): void {
		this.#created?.destroy();
		this.#created = undefined;
		this.#attachedOutlet = undefined;
		this.#bodyReady.set(false);
	}

	#followBlocking(): void {
		afterRenderEffect((onCleanup) => {
			const root = this.root()?.nativeElement;
			const shell = this.shell()?.nativeElement;
			if (!(this.shouldShow() && this.effectiveBlocking() && root && shell)) {
				return;
			}
			const card = untracked(this.card)?.nativeElement;
			const release = attachPageBlock(root);
			const untrap = attachTopLayerTrap(shell, {
				initialFocus: card ?? 'first-tabbable',
			});
			onCleanup(() => {
				untrap();
				release();
			});
		});
	}

	#followEscape(): void {
		afterRenderEffect((onCleanup) => {
			if (!this.shouldShow()) {
				return;
			}
			const onKeyDown = (event: KeyboardEvent) => {
				if (event.key !== 'Escape' || event.defaultPrevented) {
					return;
				}
				const blocking = untracked(this.effectiveBlocking);
				const shell = this.shell()?.nativeElement;
				const focusInside = Boolean(
					shell?.contains(this.#document.activeElement)
				);
				const targetInside =
					event.target instanceof Node &&
					Boolean(shell?.contains(event.target));
				if (!(blocking || focusInside || targetInside)) {
					return;
				}
				if (untracked(this.isReopened)) {
					event.preventDefault();
					this.close();
				} else if (
					untracked(this.#expandedInBanner) &&
					!untracked(this.allInOne)
				) {
					event.preventDefault();
					this.#pendingExpandFocus = true;
					this.#expandedInBanner.set(false);
					this.#selectedTab.set(null);
				}
			};
			this.#document.addEventListener('keydown', onKeyDown);
			onCleanup(() => this.#document.removeEventListener('keydown', onKeyDown));
		});
	}

	#followReopenedFocus(): void {
		let restoreTimer: ReturnType<typeof setTimeout> | undefined;
		let restoreFrame = 0;
		const cancelRestore = () => {
			clearTimeout(restoreTimer);
			if (restoreFrame && typeof cancelAnimationFrame === 'function') {
				cancelAnimationFrame(restoreFrame);
			}
			restoreFrame = 0;
		};
		inject(DestroyRef).onDestroy(cancelRestore);

		effect(() => {
			if (this.isReopened() && !this.#wasReopened) {
				if (!this.#settingsOpener) {
					this.#settingsOpener = deepActiveElement(this.#document);
				}
				this.#pendingPanelFocus = readFocusModality(undefined, this.#document);
			}
		});

		afterRenderEffect(() => {
			const reopened = this.isReopened();
			const showing = this.shouldShow();
			if (reopened && !this.#wasReopened) {
				this.#wasReopened = true;
				cancelRestore();
				return;
			}
			if (!reopened && this.#wasReopened) {
				this.#wasReopened = false;
				this.#pendingPanelFocus = null;
				const opener = this.#settingsOpener;
				this.#settingsOpener = null;
				const active = deepActiveElement(this.#document);
				const root = untracked(this.root)?.nativeElement;
				const lost =
					active === null ||
					active === this.#document.body ||
					active === this.#document.documentElement ||
					Boolean(root?.contains(active));
				if (!lost) {
					return;
				}
				if (showing) {
					const customize = untracked(
						this.card
					)?.nativeElement.querySelector<HTMLElement>(
						'[data-testid="iab-consent-banner-customize-button"]'
					);
					(customize ?? untracked(this.card)?.nativeElement)?.focus({
						preventScroll: true,
					});
					return;
				}
				restoreFocus({ fallbacks: RETURN_TARGETS, opener });
				// A portaled fallback (such as `<inth-consent-banner-trigger>`) moves
				// to `<body>` after its first render, which drops focus back to
				// `document.body`; retry once the move settles.
				const tryRestore = () => {
					const settled = deepActiveElement(this.#document);
					if (
						settled === null ||
						settled === this.#document.body ||
						settled === this.#document.documentElement
					) {
						return restoreFocus({ fallbacks: RETURN_TARGETS, opener });
					}
					return settled;
				};
				cancelRestore();
				restoreTimer = setTimeout(() => {
					if (!tryRestore() && typeof requestAnimationFrame === 'function') {
						restoreFrame = requestAnimationFrame(() => {
							restoreFrame = 0;
							tryRestore();
						});
					}
				}, 0);
			}
		});
	}

	#followFocus(): void {
		afterRenderEffect((onCleanup) => {
			const expanded = this.expanded();
			const reopened = this.isReopened();
			const bodyReady = this.#bodyReady();
			const modality = this.#pendingPanelFocus;
			if (!((expanded || reopened) && bodyReady && modality)) {
				return;
			}
			this.#pendingPanelFocus = null;
			onCleanup(
				focusExpandedPanel({
					container: () => this.panel()?.nativeElement,
					fallback: () => this.card()?.nativeElement,
					modality,
				})
			);
		});

		// Customize unmounts when the banner unfolds, which drops focus to
		// `<body>`. A failed load keeps it in the banner, where Tab reaches Retry.
		afterRenderEffect(() => {
			if (!this.loadFailed()) {
				return;
			}
			const active = deepActiveElement(this.#document);
			if (
				active === null ||
				active === this.#document.body ||
				active === this.#document.documentElement
			) {
				this.card()?.nativeElement.focus({ preventScroll: true });
			}
		});

		afterRenderEffect(() => {
			if (!this.expanded() && this.#pendingExpandFocus) {
				this.#pendingExpandFocus = false;
				this.card()
					?.nativeElement.querySelector<HTMLElement>(
						'[data-testid="iab-consent-banner-customize-button"]'
					)
					?.focus({ preventScroll: true });
			}
		});
	}

	/** @internal */
	protected toStyle(style: Parameters<typeof toStyleAttributeValue>[0]) {
		return toStyleAttributeValue(style) ?? null;
	}

	/** @internal */
	protected cx(...names: (string | undefined)[]): string | null {
		if (this.resolvedNoStyle()) {
			return null;
		}
		const joined = names
			.filter((name): name is string => Boolean(name))
			.join(' ');
		return joined || null;
	}

	#look(button: IABActionButton) {
		return resolveActionAppearance(
			this.#theme.theme(),
			button,
			button === 'save' || button === this.primaryButton()
		);
	}

	/** @internal */
	protected buttonMode(button: IABActionButton): string {
		return this.#look(button).mode;
	}

	/** @internal */
	protected buttonVariant(button: IABActionButton): string {
		return this.#look(button).variant;
	}

	/** @internal */
	protected openFold(tab: IABPreferenceTab, event?: Event): void {
		this.#selectedTab.set(tab);
		this.#expandedInBanner.set(true);
		this.#pendingPanelFocus = readFocusModality(event, this.#document);
		void this.#load();
	}

	/** @internal */
	protected selectTab(tab: IABPreferenceTab): void {
		this.#selectedTab.set(tab);
	}

	/** @internal */
	protected warm(): void {
		if (untracked(this.#applies)) {
			void this.#load();
		}
	}

	/** @internal */
	protected retryLoad(): void {
		void this.#load();
	}

	/** @internal */
	protected close(): void {
		this.#expandedInBanner.set(false);
		this.#selectedTab.set(null);
		if (untracked(this.isReopened)) {
			this.#consent.setActiveUI('none');
		} else if (this.#sessionClose()) {
			this.#session?.close();
		}
	}

	/** @internal */
	protected async acceptAll(): Promise<void> {
		this.#expandedInBanner.set(false);
		this.#selectedTab.set(null);
		this.#iab()?.acceptAll();
		await this.#save();
	}

	/** @internal */
	protected async rejectAll(): Promise<void> {
		this.#expandedInBanner.set(false);
		this.#selectedTab.set(null);
		this.#iab()?.rejectAll();
		await this.#save();
	}

	/** @internal */
	protected async saveSettings(): Promise<void> {
		this.#expandedInBanner.set(false);
		this.#selectedTab.set(null);
		await this.#save();
	}

	async #save(): Promise<void> {
		const state = this.#iab();
		if (!state) {
			return;
		}
		await saveSessionIABSurface(
			this.#consent.kernel(),
			() => this.#iab()?.tcString,
			() => state.save()
		);
	}
}
