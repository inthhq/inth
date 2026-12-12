/**
 * The consent prompt: a Card, Banner or Drawer rendered from the policies
 * session's envelope. The container modules beside this file name the
 * stylesheets of one container each, so a page downloads only the container
 * it renders.
 *
 * @packageDocumentation
 */

import { isPlatformBrowser, NgTemplateOutlet } from '@angular/common';
import type { ElementRef, Signal } from '@angular/core';
import {
	afterNextRender,
	afterRenderEffect,
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	effect,
	inject,
	input,
	linkedSignal,
	PendingTasks,
	PLATFORM_ID,
	signal,
	TemplateRef,
	untracked,
	viewChild,
} from '@angular/core';
import type { ResolvedConsentLayout } from '@inth/sdk/engine';
import { isStaticBannerShownInDom } from '@inth/sdk/runtime/deferred-boot';
import { announcementText } from '@inth/sdk/surface-state';
import {
	attachLiveRegion,
	attachPageBlock,
	attachScrollFades,
	attachTopLayerTrap,
	deepActiveElement,
	focusExpandedPanel,
	readFocusModality,
	restoreFocus,
} from '@inth/sdk/ui/primitives/surface';
import type {
	FocusModality,
	LiveRegion,
} from '@inth/sdk/ui/primitives/surface';
import dialogStyles from '@inth/sdk/ui/styles/components/consent-dialog';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import * as dialogSheet from '@inth/sdk/ui/styles/sheets/dialog-deferred';
import * as expandSheet from '@inth/sdk/ui/styles/sheets/expand-deferred';
import type { AllThemeKeys } from '@inth/sdk/ui/theme';
import { brandingTagHiddenText, resolveBrandingTag } from '@inth/sdk/ui/utils';
import type {
	SurfaceHost,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import {
	envelopePanel,
	panelClose,
	panelNoticeAction,
} from '@inth/sdk/ui/utils/envelope-primitives';
import { SESSION_CLASSES } from '@inth/sdk/ui/utils/envelope-styles';
import { SAVE_CONTROL } from '@inth/sdk/ui/utils/envelope-surface';
import type {
	SurfaceAction,
	SurfaceLabel,
} from '@inth/sdk/ui/utils/envelope-surface';
import { isLateEntry } from '@inth/sdk/ui/utils/late-entry';
import { equalWeight } from '@inth/sdk/ui/utils/surface-parts';
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';

import { ConsentManager } from '../core/consent-manager';
import { ConsentStyles, SURFACE_SCOPES } from '../core/consent-styles';
import { ConsentTheme } from '../core/consent-theme';
import { NoStyleScope, resolveNoStyle } from '../core/no-style-scope';
import { uniqueId } from '../core/unique-id';
import { registerDialogWarmer, warmDialog } from '../core/warm-dialog';
import { ChoiceButton } from '../parts/choice-button';
import { CloseIcon } from '../parts/close-icon';
import {
	injectPhoneLayout,
	injectSurfaceSession,
} from '../parts/inject-surface-session';
import { bool, cx, slotPart } from '../parts/part-class-names.model';
import {
	sessionCategories,
	SessionCategoryGroup,
	SessionRightsRow,
	SessionView,
} from '../parts/session-choices';
import { BrandMarkIcon } from '../shared/brand-mark-icon';
import { ConsentSession } from '../shared/consent-session';
import {
	InlineLegalLinks,
	legalLinkEntries,
	packLegalLabels,
} from '../shared/inline-legal-links';
import type { LegalLinkSelection } from '../shared/inline-legal-links';
import { SessionBinding } from '../shared/session-binding';
import { removeStaticBanner } from '../shared/static-banner-handoff';
import type { ContainerModule, PromptSurfaceOptions } from './prompt-loaders';
import { PromptOptionsPanel } from './prompt-options-panel';

const OPEN_WAIT_MS = 200;
const CHOICE_LIMIT_MS = 5000;
const OPTION_SHEETS = [expandSheet, dialogSheet];
const CARD_LINKS: LegalLinkSelection = ['privacyPolicy', 'cookiePolicy'];

type SessionAction =
	| 'reject'
	| 'accept'
	| 'customize'
	| 'dismiss'
	| 'save'
	| 'notice';

interface HeldChoice {
	readonly state: SurfaceState | null;
	readonly expanded: boolean;
	readonly reopened: boolean;
}

interface ShownText {
	readonly text: string | undefined;
	readonly lang: string | null;
	readonly dir: string | null;
}

const NO_TEXT: ShownText = {
	dir: null,
	lang: null,
	text: undefined,
};

const RETURN_TARGETS = [
	'[data-testid="privacy-choices-link"]',
	'[data-testid="consent-dialog-trigger"]',
];

const focusReturnTarget = function focusReturnTarget(): void {
	restoreFocus({ fallbacks: RETURN_TARGETS });
};

type Phase = 'hidden' | 'shown';

/**
 * The consent prompt for one container, rendered from the policies session's
 * envelope.
 *
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { '[style.display]': "'contents'" },
	imports: [
		BrandMarkIcon,
		ChoiceButton,
		CloseIcon,
		InlineLegalLinks,
		NgTemplateOutlet,
		PromptOptionsPanel,
		SessionBinding,
		SessionCategoryGroup,
		SessionRightsRow,
	],
	providers: [NoStyleScope, SessionView],
	selector: 'inth-prompt-surface',
	template: `<div
			#pageRegion
			[attr.class]="surfaceStyles.visuallyHidden"
			data-testid="consent-banner-announcement"
		></div>
		@if (showing()) {
			<div
				#root
				[attr.class]="rootPart().className"
				[style]="rootPart().style"
				[attr.data-prompt]="prompt()"
				[attr.data-container]="sessionPlacement()"
				[attr.data-placement]="layout().placement"
				[attr.data-flow]="layout().flow"
				[attr.data-edge-style]="layout().edgeStyle"
				[attr.data-blocking]="layout().blocking ? 'true' : null"
				[attr.data-close]="sessionClose() || asSettings() ? 'true' : null"
				[attr.data-expanded]="expanded() ? 'true' : null"
				[attr.data-reopened]="asSettings() ? 'true' : null"
				data-state="open"
				[attr.data-variant]="variant()"
				[attr.data-animation]="options().disableAnimation ? 'off' : null"
				[attr.data-entry]="
					lateEntry() && !options().disableAnimation ? 'late' : 'immediate'
				"
				data-testid="consent-banner-root"
				data-inth-surface="banner"
				[attr.dir]="sessionDir()"
				[attr.lang]="sessionLanguage()"
				[attr.inert]="frozen() ? '' : null"
				[inthSessionBind]="'surface'"
			>
				@if (layout().blocking) {
					<div
						[attr.class]="
							part('consentBannerOverlay', surfaceStyles.scrim).className
						"
						[style]="part('consentBannerOverlay').style"
						aria-hidden="true"
						data-testid="consent-banner-overlay"
					></div>
				}
				<div
					#shell
					[attr.class]="cx(surfaceStyles.shell, containerStyles().shell)"
					[attr.role]="layout().blocking ? 'dialog' : null"
					[attr.aria-modal]="layout().blocking ? 'true' : null"
					[attr.aria-labelledby]="layout().blocking ? ids.title : null"
					[attr.aria-describedby]="describedBy()"
					data-testid="consent-banner-shell"
				>
					<ng-container [ngTemplateOutlet]="tagTemplate" />
					<section
						#card
						[attr.class]="
							part(
								'consentBannerCard',
								surfaceStyles.card,
								containerStyles().card
							).className
						"
						[style]="part('consentBannerCard').style"
						[attr.role]="layout().blocking ? null : 'region'"
						[attr.aria-labelledby]="layout().blocking ? null : ids.title"
						tabindex="-1"
						data-testid="consent-banner-card"
					>
						@if (barCollapsed()) {
							<h2
								[attr.class]="
									part('consentBannerTitle', surfaceStyles.visuallyHidden)
										.className
								"
								[style]="part('consentBannerTitle').style"
								[attr.id]="ids.title"
								[attr.lang]="titleText().lang"
								[attr.dir]="titleText().dir"
								data-testid="consent-banner-title"
							>
								{{ heading() }}
							</h2>
							<div [attr.class]="cx(containerStyles().row)">
								<p
									[attr.class]="
										part('consentBannerDescription', containerStyles().text)
											.className
									"
									[style]="part('consentBannerDescription').style"
									[attr.lang]="bodyText().lang"
									[attr.dir]="bodyText().dir"
									[attr.data-inth-carrier]="
										carriesFirstLayer() ? 'firstLayer' : null
									"
									[inthSessionCarrier]="
										carriesFirstLayer() ? 'firstLayer' : undefined
									"
									[attr.id]="ids.description"
									data-testid="consent-banner-description"
								>
									{{ description() }}
									@if (hasBarLinks()) {
										<span
											inth-inline-legal-links
											[links]="barLinks()"
											[packLabels]="packLegal()"
											[sessionUrls]="sessionUrls()"
											[testIdPrefix]="'consent-banner-legal-link'"
										></span>
									}
								</p>
								<div
									[attr.class]="
										part('consentBannerFooter', containerStyles().actions)
											.className
									"
									[style]="part('consentBannerFooter').style"
									data-testid="consent-banner-footer"
								>
									<ng-container
										[ngTemplateOutlet]="summaryRowTemplate"
										[ngTemplateOutletContext]="{ inBar: true }"
									/>
								</div>
								@if (asSettings()) {
									<ng-container [ngTemplateOutlet]="settingsCloseTemplate" />
								} @else {
									@if (sessionClose(); as close) {
										<ng-container
											[ngTemplateOutlet]="closeTemplate"
											[ngTemplateOutletContext]="{ $implicit: close }"
										/>
									}
								}
							</div>
							<ng-container [ngTemplateOutlet]="statusTemplate" />
						} @else {
							<div
								[attr.class]="
									part(
										'consentBannerHeader',
										surfaceStyles.head,
										containerStyles().head
									).className
								"
								[style]="part('consentBannerHeader').style"
								data-testid="consent-banner-header"
							>
								<h2
									[attr.class]="
										part('consentBannerTitle', surfaceStyles.title).className
									"
									[style]="part('consentBannerTitle').style"
									[attr.id]="ids.title"
									[attr.lang]="titleText().lang"
									[attr.dir]="titleText().dir"
									data-testid="consent-banner-title"
								>
									{{ heading() }}
								</h2>
								<p
									[attr.class]="
										part('consentBannerDescription', surfaceStyles.description)
											.className
									"
									[style]="part('consentBannerDescription').style"
									[attr.lang]="bodyText().lang"
									[attr.dir]="bodyText().dir"
									[attr.data-inth-carrier]="
										carriesFirstLayer() ? 'firstLayer' : null
									"
									[inthSessionCarrier]="
										carriesFirstLayer() ? 'firstLayer' : undefined
									"
									[attr.id]="ids.description"
									data-testid="consent-banner-description"
								>
									{{ description() }}
									@if (hasLinks()) {
										<span
											inth-inline-legal-links
											[links]="links()"
											[packLabels]="packLegal()"
											[sessionUrls]="sessionUrls()"
											[testIdPrefix]="'consent-banner-legal-link'"
										></span>
									}
								</p>
								@if (asSettings()) {
									<ng-container [ngTemplateOutlet]="settingsCloseTemplate" />
								} @else {
									@if (sessionClose(); as close) {
										<ng-container
											[ngTemplateOutlet]="closeTemplate"
											[ngTemplateOutletContext]="{ $implicit: close }"
										/>
									}
								}
							</div>
							@if (allInOne()) {
								<div
									[attr.class]="
										part('consentBannerExpand', containerStyles().body)
											.className
									"
									[style]="part('consentBannerExpand').style"
									data-testid="consent-banner-expand-panel"
								>
									<ng-container [ngTemplateOutlet]="scrollTemplate" />
								</div>
							} @else {
								<div
									[attr.class]="
										part('consentBannerExpand', expandStyles.panel).className
									"
									[style]="part('consentBannerExpand').style"
									[attr.id]="ids.panel"
									[attr.data-open]="bool(expanded())"
									[attr.inert]="expanded() ? null : ''"
									data-testid="consent-banner-expand-panel"
								>
									<div [attr.class]="cx(expandStyles.inner)">
										<ng-container [ngTemplateOutlet]="scrollTemplate" />
									</div>
								</div>
							}
							<ng-container [ngTemplateOutlet]="statusTemplate" />
							<div
								[attr.class]="
									part(
										'consentBannerFooter',
										surfaceStyles.footer,
										containerStyles().footer
									).className
								"
								[style]="part('consentBannerFooter').style"
								data-testid="consent-banner-footer"
							>
								@if (showDoneFooter()) {
									<button
										inth-choice-button
										[primary]="true"
										data-testid="consent-banner-done-button"
										(click)="closeReopened()"
									>
										{{ doneLabel() }}
									</button>
								} @else {
									<ng-container
										[ngTemplateOutlet]="summaryRowTemplate"
										[ngTemplateOutletContext]="{ inBar: false }"
									/>
								}
							</div>
						}
					</section>
				</div>
			</div>
		}
		<ng-template #tagTemplate>
			@if (tag(); as tag) {
				<a
					[attr.class]="tagClass()"
					[attr.href]="tag.href"
					target="_blank"
					rel="noreferrer"
					><span>{{ translations().common.securedBy }}</span
					><svg
						inth-brand-mark-icon
						[mark]="tag.brand === 'inth' ? 'inth' : 'c15t'"
						[attr.class]="surfaceStyles.tagMark"
					></svg
					><span [attr.class]="surfaceStyles.visuallyHidden">{{
						tagHiddenText(tag.brand, translations().common.opensInNewTab)
					}}</span></a
				>
			}
		</ng-template>
		<ng-template #scrollTemplate>
			<div
				#scroll
				[attr.class]="cx(expandStyles.scroll)"
				tabindex="-1"
				data-testid="consent-banner-body"
			>
				@defer (when wantPanel(); prefetch when warmPanel()) {
					<ng-container
						inthPromptOptions
						#panel="inthPromptOptions"
						(ready)="panelReady.set(true)"
					>
						@for (
							right of panel.sheetsReady() ? sessionRights() : [];
							track right.control.id + ':' + right.key
						) {
							<section
								inth-session-rights-row
								[surface]="'consent-banner'"
								[idPrefix]="idPrefix"
								[source]="panelSource()"
								[right]="right"
								[slot]="'consentBannerRightsRow'"
								[inthSessionBind]="right.control.id"
							></section>
						}
						@if (panel.sheetsReady() && sessionStale()) {
							<output
								[attr.class]="cx(dialogStyles.note)"
								data-testid="consent-banner-stale"
								>{{ sessionStale() }}</output
							>
						}
						@if (panel.sheetsReady() && sessionCategoriesShown()) {
							<div
								inth-session-category-group
								[surface]="'consent-banner'"
								[idPrefix]="idPrefix"
								[source]="panelSource()"
							></div>
						}
					</ng-container>
				}
			</div>
		</ng-template>
		<ng-template #statusTemplate>
			<output
				[attr.class]="cx(surfaceStyles.visuallyHidden)"
				aria-live="polite"
				aria-atomic="true"
				data-testid="consent-banner-status"
				>{{ statusText() }}</output
			>
		</ng-template>
		<ng-template
			#expandTemplate
			let-inBar="inBar"
		>
			<button
				inth-choice-button
				[consentAction]="'customize'"
				[earlyTap]="true"
				[primary]="primaryFor('customize', true)"
				[attr.aria-expanded]="bool(expanded())"
				[attr.aria-controls]="inBar ? null : ids.panel"
				data-testid="consent-banner-customize-button"
				[inthSessionBind]="firstControl('customize')"
				(click)="customize()"
				(focus)="warm()"
				(pointerenter)="warm()"
			>
				{{ actionLabel('customize') }}
			</button>
		</ng-template>
		<ng-template
			#sessionNoticeTemplate
			let-inBar="inBar"
		>
			@if (sessionNotice(); as action) {
				<button
					type="button"
					[attr.class]="
						part('consentBannerRightLink', surfaceStyles.rightLink).className
					"
					[style]="part('consentBannerRightLink').style"
					[attr.aria-expanded]="bool(expanded())"
					[attr.aria-controls]="inBar ? null : ids.panel"
					data-action="customize"
					[attr.data-inth-control]="action.control.id"
					data-testid="consent-banner-right-link-opt-out"
					[inthSessionBind]="action.control.id"
					(click)="pressNotice()"
					(focus)="warm()"
					(pointerenter)="warm()"
				>
					@if (action.label.lang) {
						<span
							[attr.lang]="action.label.lang"
							[attr.dir]="action.label.dir ?? null"
							>{{ action.label.text }}</span
						>
					} @else {
						{{ action.label.text }}
					}
				</button>
			}
		</ng-template>
		<ng-template #settingsCloseTemplate>
			<button
				type="button"
				[attr.class]="cx(surfaceStyles.close)"
				[attr.aria-label]="settingsCloseLabel()"
				data-testid="consent-banner-settings-close"
				(click)="closeReopened()"
			>
				<svg inth-close-glyph></svg>
			</button>
		</ng-template>
		<ng-template
			#closeTemplate
			let-close
		>
			<button
				type="button"
				[attr.class]="cx(surfaceStyles.close)"
				[attr.aria-label]="close.label.text"
				[attr.lang]="close.label.lang ?? null"
				[attr.dir]="close.label.dir ?? null"
				[attr.data-inth-control]="close.control.id"
				data-testid="consent-banner-close"
				[inthSessionBind]="close.control.id"
				(click)="closeNow()"
			>
				<svg inth-close-glyph></svg>
			</button>
		</ng-template>
		<ng-template
			#summaryTemplate
			let-action
			let-inBar="inBar"
		>
			@switch (action) {
				@case ('notice') {
					<ng-container
						[ngTemplateOutlet]="sessionNoticeTemplate"
						[ngTemplateOutletContext]="{ inBar: inBar }"
					/>
				}
				@case ('reject') {
					<ng-container [ngTemplateOutlet]="refuseTemplate" />
				}
				@case ('accept') {
					<ng-container [ngTemplateOutlet]="allowTemplate" />
				}
				@case ('dismiss') {
					<ng-container [ngTemplateOutlet]="okTemplate" />
				}
				@case ('save') {
					<ng-container [ngTemplateOutlet]="saveTemplate" />
				}
				@default {
					<ng-container
						[ngTemplateOutlet]="expandTemplate"
						[ngTemplateOutletContext]="{ inBar: inBar }"
					/>
				}
			}
		</ng-template>
		<ng-template #refuseTemplate>
			<button
				inth-choice-button
				[consentAction]="'reject'"
				[earlyTap]="true"
				[mode]="equalWeight().shared('reject')?.mode"
				[primary]="primaryFor('reject', false)"
				[variant]="equalWeight().shared('reject')?.variant"
				data-testid="consent-banner-reject-button"
				[inthSessionBind]="actionControl('reject')"
				(click)="sessionAct('reject')"
			>
				{{ actionLabel('reject') }}
			</button>
		</ng-template>
		<ng-template #allowTemplate>
			<button
				inth-choice-button
				[consentAction]="'accept'"
				[earlyTap]="true"
				[mode]="equalWeight().shared('accept')?.mode"
				[primary]="primaryFor('accept', false)"
				[variant]="equalWeight().shared('accept')?.variant"
				data-testid="consent-banner-accept-button"
				[inthSessionBind]="actionControl('accept')"
				(click)="sessionAct('accept')"
			>
				{{ actionLabel('accept') }}
			</button>
		</ng-template>
		<ng-template #saveTemplate>
			<button
				inth-choice-button
				[consentAction]="'save'"
				[primary]="primaryFor('save', true)"
				[slot]="'consentBannerSaveButton'"
				data-testid="consent-banner-save-button"
				[inthSessionBind]="settingsControl('save')"
				(click)="sessionAct('save')"
			>
				{{ actionLabel('save') }}
			</button>
		</ng-template>
		<ng-template #okTemplate>
			<button
				inth-choice-button
				[consentAction]="'dismiss'"
				[earlyTap]="true"
				[primary]="primaryFor('dismiss', true)"
				data-testid="consent-banner-dismiss-button"
				[inthSessionBind]="firstControl('dismiss')"
				(click)="sessionAct('dismiss')"
			>
				{{ actionLabel('dismiss') }}
			</button>
		</ng-template>
		<ng-template
			#summaryRowTemplate
			let-inBar="inBar"
		>
			@for (group of summaryGroups(); track $index) {
				@if (group.length > 1) {
					<div
						[attr.class]="
							withEqualWeight(
								group,
								part(
									'consentBannerFooterSubGroup',
									surfaceStyles.actionGroup,
									containerStyles().actionGroup
								).className
							)
						"
						[style]="part('consentBannerFooterSubGroup').style"
						data-testid="consent-banner-footer-sub-group"
					>
						@for (action of group; track action) {
							<ng-container
								[ngTemplateOutlet]="summaryTemplate"
								[ngTemplateOutletContext]="{
									$implicit: action,
									inBar: inBar,
								}"
							/>
						}
					</div>
				} @else {
					<ng-container
						[ngTemplateOutlet]="summaryTemplate"
						[ngTemplateOutletContext]="{
							$implicit: group[0],
							inBar: inBar,
						}"
					/>
				}
			}
		</ng-template>`,
})
export class PromptSurface {
	readonly #consent = inject(ConsentManager);
	readonly #theme = inject(ConsentTheme);
	readonly #styles = inject(ConsentStyles);

	readonly options = input.required<PromptSurfaceOptions>();
	readonly containerModule = input.required<ContainerModule>();

	/** @internal */
	protected readonly surfaceStyles = surfaceStyles;
	/** @internal */
	protected readonly tagHiddenText = brandingTagHiddenText;
	/** @internal */
	protected readonly expandStyles = expandStyles;
	/** @internal */
	protected readonly dialogStyles = dialogStyles;
	/** @internal */
	protected readonly bool = bool;
	/** @internal */
	protected readonly translations = this.#consent.copy;

	readonly #noStyleInput = computed(() => this.options().noStyle);
	readonly #noStyle = resolveNoStyle(this.#noStyleInput);
	readonly #surface = injectSurfaceSession();
	readonly #phone = injectPhoneLayout();

	/** @internal */
	protected readonly session = inject(ConsentSession);
	readonly #activeUI = computed(() => this.#consent.activeUI() ?? 'none');
	readonly #liveState = computed(() => this.session.state());
	readonly #reopened = computed(
		() =>
			!this.#consent.isIABActive() &&
			this.#liveState().settings !== null &&
			this.#activeUI() === 'dialog'
	);
	readonly #heldState = linkedSignal<SurfaceState | null, SurfaceState | null>({
		computation: (live, previous) =>
			!live?.banner && previous?.value?.banner ? previous.value : live,
		source: this.#liveState,
	});
	readonly #choice = signal<HeldChoice | null>(null);
	readonly #held = computed(() => {
		const live = this.#liveState();
		const held = this.#heldState();
		return !live.banner && !this.#reopened() && held?.banner ? held : live;
	});
	readonly #sessionState: Signal<SurfaceState | null> = computed(
		() => this.#choice()?.state ?? this.#held()
	);
	/** @internal */
	protected readonly asSettings = computed(
		() => this.#choice()?.reopened ?? this.#reopened()
	);

	/** @internal */
	protected readonly bannerHost: SurfaceHost = {
		closeSettings: () => undefined,
		openSettings: () => this.#openInPlace(),
	};
	readonly #settingsHost: SurfaceHost = {
		closeSettings: () => this.session.closeSettings(),
		openSettings: () => this.session.openSettings(),
	};

	/** @internal */
	protected readonly idPrefix = uniqueId('inth-banner');
	/** @internal */
	protected readonly ids = {
		description: `${this.idPrefix}-description`,
		panel: `${this.idPrefix}-panel`,
		title: `${this.idPrefix}-title`,
	};

	private readonly root = viewChild<ElementRef<HTMLElement>>('root');
	private readonly shell = viewChild<ElementRef<HTMLElement>>('shell');
	private readonly card = viewChild<ElementRef<HTMLElement>>('card');
	private readonly scroll = viewChild<ElementRef<HTMLElement>>('scroll');
	private readonly scrollTemplate = viewChild('scrollTemplate', {
		read: TemplateRef,
	});
	private readonly pageRegion =
		viewChild.required<ElementRef<HTMLElement>>('pageRegion');

	/** @internal */
	protected readonly containerStyles = computed(
		() => this.containerModule().styles
	);
	/** @internal */
	protected readonly layout = computed((): ResolvedConsentLayout => {
		const shown = this.#sessionState();
		const container =
			shown && shown !== this.#liveState() && shown.layout
				? shown.layout
				: this.options().container;
		return this.#phone() ? container.phone : container.desktop;
	});
	/** @internal */
	protected readonly variant = computed<'notice' | 'choice'>(() => {
		const state = this.#sessionState();
		const shown = state?.banner?.view.envelope ?? state?.envelope;
		return shown?.firstLayer === 'notice' ? 'notice' : 'choice';
	});
	/** @internal */
	protected readonly prompt = computed(
		() => this.#sessionState()?.banner?.view.envelope.hash ?? null
	);
	/** @internal */
	protected readonly sessionPlacement = computed(
		() => this.#sessionState()?.layout?.desktop.placement ?? null
	);
	/** @internal */
	protected readonly sessionLanguage = computed(
		() => this.#sessionState()?.text.language ?? null
	);
	/** @internal */
	protected readonly sessionDir = computed(
		() => this.#sessionState()?.text.dir ?? null
	);
	/** @internal */
	protected readonly sessionUrls = computed(
		() => this.session.session.view?.legalLinks
	);
	/** @internal */
	protected readonly packLegal = computed(() => {
		const state = this.#sessionState();
		return state ? packLegalLabels(state) : undefined;
	});
	readonly #wantsShow = computed(
		() =>
			!this.#consent.isIABActive() &&
			((this.#liveState().banner !== null &&
				this.#activeUI() !== 'dialog' &&
				this.options().showPrompt) ||
				this.#reopened())
	);

	/**
	 * The prompt has no exit animation: it goes as soon as it is answered.
	 * @internal
	 */
	protected readonly phase = computed<Phase>(() =>
		this.#wantsShow() ? 'shown' : 'hidden'
	);

	/**
	 * Whether the banner showed after the page painted, decided each time it
	 * shows, as React's `useLateEntry`. One that shows with the first paint
	 * (server HTML, or a fast load) skips its entrance animation.
	 * @internal
	 */
	protected readonly lateEntry = linkedSignal<boolean, boolean>({
		computation: (wantsShow, previous) => {
			if (!wantsShow || previous === undefined) {
				return false;
			}
			// One that takes the place of the static banner a build put in
			// `index.html` is already on screen: it appears at once.
			return previous.source
				? previous.value
				: isLateEntry() && !isStaticBannerShownInDom();
		},
		source: () => this.#wantsShow(),
	});

	/** @internal */
	protected readonly allInOne = computed(
		() => this.layout().flow === 'all-in-one'
	);
	readonly #liveExpanded = computed(
		() =>
			!this.allInOne() && (this.#surface.state().expanded || this.#reopened())
	);
	readonly #heldExpanded = linkedSignal<
		{ wantsShow: boolean; expanded: boolean },
		boolean
	>({
		computation: ({ wantsShow, expanded }, previous) =>
			wantsShow || previous === undefined ? expanded : previous.value,
		source: () => ({
			expanded: this.#liveExpanded(),
			wantsShow: this.#wantsShow(),
		}),
	});
	/** @internal */
	protected readonly expanded = computed(
		() =>
			!this.allInOne() &&
			(this.#choice()?.expanded ??
				(this.#wantsShow() ? this.#liveExpanded() : this.#heldExpanded()))
	);
	/** @internal */
	protected readonly frozen = computed(
		() => this.#choice() !== null && this.#wantsShow()
	);
	/** @internal */
	protected readonly barCollapsed = computed(
		() =>
			(this.layout().type === 'banner' || this.layout().type === 'pill') &&
			!this.expanded()
	);
	/** @internal */
	protected readonly showing = computed(() => this.phase() !== 'hidden');
	readonly #blocking = computed(
		() => this.layout().blocking && this.phase() === 'shown'
	);
	/** @internal */
	protected readonly optionsOpen = computed(
		() => this.allInOne() || this.expanded()
	);
	readonly #panelWanted = signal(false);
	/** @internal */
	protected readonly wantPanel = computed(
		() => this.#panelWanted() || this.optionsOpen()
	);
	/** @internal */
	protected readonly warmPanel = signal(false);
	/** @internal */
	protected readonly panelReady = signal(false);
	/** @internal */
	protected readonly panelSource = computed<'banner' | 'dialog'>(() =>
		this.asSettings() ? 'dialog' : 'banner'
	);
	/** @internal */
	protected readonly settingsEU = computed(
		() =>
			this.#sessionState()?.settings?.orderedActions.includes('save') === true
	);
	readonly #rightLocked = computed(() => {
		const state = this.#sessionState();
		if (!state) {
			return false;
		}
		return state.rightEntries.some(
			({ control }) =>
				control.disabled === true && state.text.noteOf(control) !== null
		);
	});
	/** @internal */
	protected readonly showDoneFooter = computed(
		() => this.asSettings() && !this.settingsEU()
	);
	/** @internal */
	protected readonly doneLabel = computed(
		() => this.#sessionState()?.slots['dialog.done'] ?? ''
	);
	/** @internal */
	protected readonly settingsCloseLabel = computed(
		() => this.#sessionState()?.slots['dialog.close'] ?? ''
	);
	readonly #footerLayer = computed((): 'first' | 'settings' =>
		this.asSettings() || (this.optionsOpen() && this.variant() !== 'notice')
			? 'settings'
			: 'first'
	);
	/** @internal */
	protected readonly sessionNotice = computed(() => {
		const state = this.#sessionState();
		return state ? panelNoticeAction(state) : null;
	});
	/** @internal */
	protected readonly sessionClose = computed(() => {
		const state = this.#sessionState();
		return state ? panelClose(state) : null;
	});
	/** @internal */
	protected readonly sessionRights = computed(() => {
		const state = this.#sessionState();
		return state ? envelopePanel(state, this.panelSource()).rights : [];
	});
	/** @internal */
	protected readonly sessionCategoriesShown = computed(
		() => sessionCategories(this.#sessionState(), 'consent-banner').length > 0
	);
	/** @internal */
	protected readonly summaryGroups = computed(
		(): readonly (readonly SessionAction[])[] => {
			const footer = this.#sessionFooter();
			const settings = this.#footerLayer() === 'settings';
			const noticeVariant = this.variant() === 'notice';
			const groups = (footer?.actionGroups ?? [])
				.map((group) =>
					group.filter((action): action is Exclude<SessionAction, 'notice'> =>
						settings
							? action === 'reject' || action === 'accept' || action === 'save'
							: action === 'reject' ||
								action === 'accept' ||
								action === 'dismiss' ||
								(action === 'customize' && !this.allInOne() && !noticeVariant)
					)
				)
				.filter((group) => group.length > 0);
			return !settings && this.sessionNotice() && !this.optionsOpen()
				? [['notice'], ...groups]
				: groups;
		}
	);
	readonly #sessionFooter = computed(() => {
		const state = this.#sessionState();
		if (!state) {
			return null;
		}
		return this.#footerLayer() === 'settings'
			? state.settings
			: (state.banner?.footer ?? null);
	});
	/** @internal */
	protected readonly equalWeight = computed(() =>
		equalWeight(this.#sessionFooter(), this.#theme.theme())
	);
	/** @internal */
	protected readonly sessionStale = computed(
		() => this.#sessionState()?.staleNote ?? null
	);
	readonly #shownText = (which: 'title' | 'body') =>
		computed((): ShownText => {
			if (this.asSettings()) {
				return NO_TEXT;
			}
			const state = this.#sessionState();
			if (!state) {
				return NO_TEXT;
			}
			const shown: SurfaceLabel | null = state.banner?.[which] ?? null;
			if (!shown) {
				return {
					...NO_TEXT,
					text: which === 'title' ? state.title : state.description,
				};
			}
			const other = shown.lang !== state.text.language;
			return {
				dir: other ? getTextDirection(shown.lang) : null,
				lang: other ? shown.lang : null,
				text: shown.text,
			};
		});
	/** @internal */
	protected readonly titleText = this.#shownText('title');
	/** @internal */
	protected readonly bodyText = this.#shownText('body');
	/** @internal */
	protected readonly carriesFirstLayer = computed(
		() =>
			!this.asSettings() &&
			(this.#sessionState()?.banner?.body ?? null) !== null
	);
	/** @internal */
	protected readonly heading = computed(() => {
		const state = this.#sessionState();
		if (this.asSettings() && state) {
			return state.slots['dialog.title'] ?? '';
		}
		return this.titleText().text ?? '';
	});
	readonly #descriptionText = computed(() => {
		const state = this.#sessionState();
		if (this.asSettings() && state) {
			return !this.settingsEU() && this.#rightLocked()
				? ''
				: (state.slots['dialog.intro'] ?? '');
		}
		return this.bodyText().text ?? '';
	});
	/**
	 * A blocking dialog reads its body as its description when it opens; an
	 * empty body leaves the dialog with its name alone.
	 * @internal
	 */
	protected readonly describedBy = computed(() =>
		this.layout().blocking && this.#descriptionText().trim() !== ''
			? this.ids.description
			: null
	);
	/** @internal */
	protected readonly statusText = computed(() =>
		announcementText(this.#surface.state().announcement)
	);
	/** @internal */
	protected readonly links = computed(
		(): readonly NonNullable<LegalLinkSelection>[number][] => {
			const links = this.options().legalLinks;
			return (links === undefined ? CARD_LINKS : links) ?? [];
		}
	);
	/** @internal */
	protected readonly barLinks = computed(() =>
		this.links().filter((key) => key === 'privacyPolicy')
	);
	/** @internal */
	protected readonly hasLinks = computed(
		() =>
			legalLinkEntries(
				this.#consent.legalLinks(),
				this.links(),
				undefined,
				this.packLegal(),
				this.sessionUrls()
			).length > 0
	);
	/** @internal */
	protected readonly hasBarLinks = computed(
		() =>
			legalLinkEntries(
				this.#consent.legalLinks(),
				this.barLinks(),
				undefined,
				this.packLegal(),
				this.sessionUrls()
			).length > 0
	);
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
	protected readonly rootPart = computed(() =>
		slotPart(
			'consentBanner',
			this.#theme.theme(),
			this.#noStyle(),
			surfaceStyles.root,
			this.containerStyles().root
		)
	);

	#committed: string | null = null;
	#committedBy: HeldChoice | null = null;
	readonly #recordedBy = signal<HeldChoice | null>(null);
	#pressedWith: HTMLElement | null = null;
	#pendingOpen = false;
	#openDeadline: ReturnType<typeof setTimeout> | undefined;
	readonly #pendingTasks = inject(PendingTasks);
	#openTask: (() => void) | undefined;
	#pendingPanelFocus: FocusModality | null = null;
	#pendingExpandFocus = false;
	#settingsOpener: Element | null = null;
	#wasReopened = false;
	#pageRegionController: LiveRegion | null = null;

	constructor() {
		inject(SessionView).follow(this.#sessionState);
		effect(() => {
			if (this.#noStyle()) {
				if (this.tag() !== null) {
					this.#styles.ensureBranding();
				}
				return;
			}
			this.#styles.ensure(
				this.containerModule().sheets,
				false,
				SURFACE_SCOPES.banner
			);
		});
		afterNextRender(() => {
			this.#hostname.set(window.location.hostname);
			this.#pageRegionController = attachLiveRegion(
				this.pageRegion().nativeElement
			);
		});
		inject(DestroyRef).onDestroy(() => {
			this.#pageRegionController?.();
			this.#pageRegionController = null;
			this.#cancelPendingOpen();
		});
		if (isPlatformBrowser(inject(PLATFORM_ID))) {
			this.#replayEarlyTaps();
			// The static banner `@inth/angular/first-paint` put in `index.html`
			// leaves in the frame this banner first renders in, so the page
			// never shows both or neither.
			afterRenderEffect(() => {
				if (this.phase() === 'shown') {
					untracked(removeStaticBanner);
				}
			});
		}
		this.#followBlocking();
		this.#followCommit();
		effect((onCleanup) => {
			if (this.phase() === 'shown' && !this.asSettings()) {
				onCleanup(this.session.mountBanner());
			}
		});
		this.#followEscape();
		this.#followReopenedFocus();
		this.#followFocus();
		this.#followPendingOpen();
		this.#followHold();
		this.#followSessionChoices();
		effect(() => {
			if (!this.allInOne()) {
				return;
			}
			this.#pendingExpandFocus = false;
			if (this.#surface.state().expanded) {
				untracked(() => this.#surface.session().collapse());
			}
		});
		effect((onCleanup) => {
			if (this.phase() !== 'shown' || this.allInOne()) {
				return;
			}
			onCleanup(
				registerDialogWarmer(() => {
					this.warmPanel.set(true);
					this.#warmOptionsBlock();
				})
			);
		});
		afterRenderEffect((onCleanup) => {
			const area = this.scroll()?.nativeElement;
			if (!(area && this.optionsOpen() && this.panelReady())) {
				return;
			}
			const fades = attachScrollFades(area);
			onCleanup(() => fades());
		});
	}

	/** @internal */
	protected cx(...names: (string | undefined)[]): string | null {
		return cx(this.#noStyle(), ...names);
	}

	/** @internal */
	protected description(): string {
		return this.#descriptionText();
	}

	/** @internal */
	protected firstControl(action: SurfaceAction): string | undefined {
		return this.#sessionState()?.banner?.footer.controls[action];
	}

	/** @internal */
	protected settingsControl(action: 'reject' | 'accept' | 'save') {
		const id = this.#sessionState()?.settings?.controls[action];
		return id === SAVE_CONTROL ? undefined : id;
	}

	/** @internal */
	protected actionControl(action: 'reject' | 'accept'): string | undefined {
		return this.#footerLayer() === 'settings'
			? this.settingsControl(action)
			: this.firstControl(action);
	}

	/** @internal */
	protected actionLabel(action: SurfaceAction): string {
		const state = this.#sessionState();
		if (!state) {
			return '';
		}
		let id: string | undefined;
		if (action === 'reject' || action === 'accept') {
			id = this.actionControl(action);
		} else if (action === 'save') {
			id = this.settingsControl(action);
		} else {
			id = this.firstControl(action);
		}
		const shown =
			id === undefined ? undefined : state.text.slot(`control.${id}`);
		return shown?.text ?? state.labels[action] ?? '';
	}

	/** @internal */
	protected primaryFor(action: SurfaceAction, fallback: boolean): boolean {
		const footer = this.#sessionFooter();
		if (!footer) {
			return fallback;
		}
		const [lead] = footer.equal;
		const key =
			lead !== undefined && footer.equal.includes(action) ? lead : action;
		return footer.primaryActions.includes(key);
	}

	/** @internal */
	protected withEqualWeight(
		group: readonly string[],
		className: string | null | undefined
	): string | null {
		const equal = this.#sessionFooter()?.equal ?? [];
		if (
			!group.some((action) => (equal as readonly string[]).includes(action))
		) {
			return className ?? null;
		}
		return className
			? `${className} ${SESSION_CLASSES.equalWeight}`
			: SESSION_CLASSES.equalWeight;
	}

	/** @internal */
	protected part(key: AllThemeKeys, ...base: (string | undefined)[]) {
		return slotPart(key, this.#theme.theme(), this.#noStyle(), ...base);
	}

	#replayEarlyTaps(): void {
		let stop: (() => void) | undefined;
		afterNextRender(() => {
			stop = this.session.replayEarlyTaps(this.bannerHost);
		});
		inject(DestroyRef).onDestroy(() => stop?.());
	}

	#followCommit(): void {
		afterRenderEffect(() => {
			const phase = this.phase();
			const activeUI = this.#activeUI();
			const recordedBy = this.#recordedBy();
			if (
				phase === 'shown' ||
				this.#committed === null ||
				(this.#committedBy !== null && this.#committedBy !== recordedBy)
			) {
				return;
			}
			const message = this.#committed;
			this.#committed = null;
			this.#committedBy = null;
			if (activeUI === 'dialog') {
				return;
			}
			if (message) {
				this.#pageRegionController?.announce(message);
			}
			const active = document.activeElement;
			const root = this.root()?.nativeElement;
			if (!active || active === document.body || root?.contains(active)) {
				focusReturnTarget();
			}
		});
	}

	#followBlocking(): void {
		if (!isPlatformBrowser(inject(PLATFORM_ID))) {
			return;
		}
		afterRenderEffect((onCleanup) => {
			const root = this.root()?.nativeElement;
			const shell = this.shell()?.nativeElement;
			if (!(this.#blocking() && root && shell)) {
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
		if (!isPlatformBrowser(inject(PLATFORM_ID))) {
			return;
		}
		afterRenderEffect((onCleanup) => {
			if (this.phase() !== 'shown' || this.frozen()) {
				return;
			}
			const session = this.#surface.session();
			const { blocking } = this.layout();
			const onKeyDown = (event: KeyboardEvent) => {
				if (
					event.key !== 'Escape' ||
					event.defaultPrevented ||
					untracked(this.frozen)
				) {
					return;
				}
				const shell = this.shell()?.nativeElement;
				const focusInside = Boolean(shell?.contains(document.activeElement));
				if (this.#pendingOpen && (blocking || focusInside)) {
					this.#cancelPendingOpen();
					event.preventDefault();
					return;
				}
				if (untracked(this.#liveState).confirm && (blocking || focusInside)) {
					this.session.cancelOptBackIn();
					event.preventDefault();
					return;
				}
				if (untracked(this.#reopened) && (blocking || focusInside)) {
					this.closeReopened();
					event.preventDefault();
					return;
				}
				const outcome = session.escape({ blocking, focusInside });
				if (outcome === 'ignore') {
					return;
				}
				event.preventDefault();
				if (outcome === 'collapse') {
					this.#pendingExpandFocus = true;
				}
			};
			document.addEventListener('keydown', onKeyDown);
			onCleanup(() => document.removeEventListener('keydown', onKeyDown));
		});
	}

	#followReopenedFocus(): void {
		if (!isPlatformBrowser(inject(PLATFORM_ID))) {
			return;
		}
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
			if (this.#reopened() && !this.#wasReopened) {
				this.#settingsOpener = deepActiveElement(document);
				this.#pendingPanelFocus = readFocusModality();
			}
		});
		afterRenderEffect(() => {
			const reopened = this.#reopened();
			const wantsShow = this.#wantsShow();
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
				const active = deepActiveElement(document);
				const root = untracked(this.root)?.nativeElement;
				const lost =
					active === null ||
					active === document.body ||
					active === document.documentElement ||
					Boolean(root?.contains(active));
				if (lost && this.#committed === null) {
					if (wantsShow) {
						untracked(this.card)?.nativeElement.focus({ preventScroll: true });
					} else {
						restoreFocus({ fallbacks: RETURN_TARGETS, opener });
						// A portaled fallback (such as `<inth-consent-banner-trigger>`)
						// moves to `<body>` after its first render, which drops focus
						// back to `document.body`; restore once the move settles.
						const tryRestore = () => {
							const settled = deepActiveElement(document);
							if (
								settled === null ||
								settled === document.body ||
								settled === document.documentElement
							) {
								return restoreFocus({ fallbacks: RETURN_TARGETS, opener });
							}
							return settled;
						};
						cancelRestore();
						restoreTimer = setTimeout(() => {
							if (
								!tryRestore() &&
								typeof requestAnimationFrame === 'function'
							) {
								restoreFrame = requestAnimationFrame(() => {
									restoreFrame = 0;
									tryRestore();
								});
							}
						}, 0);
					}
				}
			}
		});
	}

	#followFocus(): void {
		afterRenderEffect((onCleanup) => {
			const expanded = this.expanded();
			const reopened = this.#reopened();
			const panelReady = this.panelReady();
			const modality = this.#pendingPanelFocus;
			if (!((expanded || reopened) && panelReady && modality)) {
				return;
			}
			this.#pendingPanelFocus = null;
			onCleanup(
				focusExpandedPanel({
					container: () => this.scroll()?.nativeElement,
					fallback: () => this.card()?.nativeElement,
					modality,
				})
			);
		});
		afterRenderEffect(() => {
			if (!this.expanded() && this.#pendingExpandFocus) {
				this.#pendingExpandFocus = false;
				this.card()
					?.nativeElement.querySelector<HTMLElement>(
						'[data-testid="consent-banner-customize-button"],[data-testid="consent-banner-right-link-opt-out"]'
					)
					?.focus({ preventScroll: true });
			}
		});
	}

	#followSessionChoices(): void {
		let wereShown = false;
		effect(() => {
			const wantsShow = this.#wantsShow();
			const shown = wantsShow && this.optionsOpen();
			untracked(() => {
				if (shown) {
					this.session.settingsOpened();
				} else if (wereShown && wantsShow) {
					this.session.dropDraft();
				}
			});
			wereShown = shown;
		});
	}

	#followHold(): void {
		effect(() => {
			const choice = this.#choice();
			const live = this.#liveState().banner ?? null;
			const reopened = this.#reopened();
			const phase = this.phase();
			if (
				choice !== null &&
				((reopened && !choice.reopened) ||
					(live !== null &&
						choice.state?.banner !== null &&
						choice.state?.banner.policy !== live.policy))
			) {
				untracked(() => this.#choice.set(null));
			}
			if (phase === 'hidden') {
				untracked(() => {
					this.#choice.set(null);
					const now = this.#liveState();
					if (!now.banner && this.#heldState() !== now) {
						this.#heldState.set(now);
					}
				});
			}
		});
		let lastPolicy: string | undefined;
		effect(() => {
			const banner = this.#liveState().banner ?? null;
			if (!banner) {
				return;
			}
			const replaced = lastPolicy !== undefined && banner.policy !== lastPolicy;
			lastPolicy = banner.policy;
			if (replaced && this.#committedBy !== null) {
				this.#committedBy = null;
				this.#committed = null;
			}
		});
		effect((onCleanup) => {
			if (!this.frozen()) {
				return;
			}
			const timer = setTimeout(() => this.#choice.set(null), CHOICE_LIMIT_MS);
			onCleanup(() => clearTimeout(timer));
		});
		afterRenderEffect(() => {
			const frozen = this.frozen();
			const wantsShow = this.#wantsShow();
			const pressed = this.#pressedWith;
			if (frozen || !pressed) {
				return;
			}
			this.#pressedWith = null;
			if (!wantsShow) {
				return;
			}
			const root = untracked(this.root)?.nativeElement;
			const scope = root?.getRootNode();
			const active = deepActiveElement(document);
			const nowhere =
				active === null ||
				active === document.body ||
				(typeof ShadowRoot !== 'undefined' &&
					scope instanceof ShadowRoot &&
					active === scope.host);
			if (nowhere) {
				(pressed.isConnected
					? pressed
					: untracked(this.card)?.nativeElement
				)?.focus({ preventScroll: true });
			}
		});
	}

	#followPendingOpen(): void {
		afterRenderEffect(() => {
			if (!(this.panelReady() && this.#pendingOpen)) {
				return;
			}
			untracked(() => {
				this.#cancelPendingOpen();
				if (!this.#mayOpen()) {
					return;
				}
				const folded = this.card()?.nativeElement.querySelector<HTMLElement>(
					'[data-testid="consent-banner-expand-panel"]'
				);
				void folded?.offsetHeight;
				for (const arriving of folded?.getAnimations?.({ subtree: true }) ??
					[]) {
					if (
						typeof CSSTransition !== 'undefined' &&
						arriving instanceof CSSTransition
					) {
						arriving.finish();
					}
				}
				this.#open();
			});
		});
		effect(() => {
			if (!this.#mayOpenSignal()) {
				untracked(() => this.#cancelPendingOpen());
			}
		});
	}

	readonly #mayOpenSignal = computed(
		() => this.#wantsShow() && !this.allInOne() && this.#choice() === null
	);

	#mayOpen(): boolean {
		return untracked(this.#mayOpenSignal);
	}

	#cancelPendingOpen(): void {
		this.#pendingOpen = false;
		clearTimeout(this.#openDeadline);
		this.#openDeadline = undefined;
		this.#openTask?.();
		this.#openTask = undefined;
	}

	/** @internal */
	protected customize(): void {
		this.sessionAct('customize');
	}

	/** @internal */
	protected pressNotice(): void {
		if (untracked(this.sessionNotice)?.kind === 'settings') {
			this.sessionAct('customize');
			return;
		}
		this.expand();
	}

	/** @internal */
	protected closeReopened(): void {
		this.session.closeSettings();
	}

	/** @internal */
	protected closeNow(): void {
		const actions = untracked(this.#sessionState)?.banner?.actions;
		if (!actions) {
			return;
		}
		this.#heldUntil('', () => actions.closed());
	}

	/** @internal */
	protected sessionAct(action: SurfaceAction): void {
		const state = untracked(this.#sessionState);
		if (!state) {
			return;
		}
		const layer = action === 'save' ? 'settings' : untracked(this.#footerLayer);
		const reopened = untracked(this.#reopened);
		const baseActions =
			layer === 'first'
				? (state.banner?.actions ?? state.actions)
				: state.actions;
		const actions = baseActions.as(reopened ? 'dialog' : 'banner');
		const host = reopened ? this.#settingsHost : this.bannerHost;
		if (action === 'customize') {
			actions.act(action, host);
			return;
		}
		let said = state.slots['announce.saved'];
		if (action === 'reject') {
			said = state.slots['announce.rejected'];
		} else if (action === 'dismiss') {
			said = '';
		}
		this.#heldUntil(said, () => actions.acted(action, host));
	}

	#hold(): HeldChoice {
		this.#cancelPendingOpen();
		const made: HeldChoice = {
			expanded: untracked(this.expanded),
			reopened: untracked(this.#reopened),
			state: untracked(this.#sessionState),
		};
		this.#choice.set(made);
		return made;
	}

	#heldUntil(said: string, answer: () => Promise<boolean>): void {
		const made = this.#hold();
		this.#committed = said;
		this.#committedBy = made;
		const pressed = deepActiveElement(document);
		this.#pressedWith =
			pressed instanceof HTMLElement &&
			untracked(this.root)?.nativeElement.contains(pressed)
				? pressed
				: null;
		const done = this.#pendingTasks.add();
		const settle = async () => {
			let recorded = false;
			try {
				recorded = await answer();
			} catch {
				recorded = false;
			} finally {
				done();
			}
			if (recorded) {
				this.#committed = said;
				this.#committedBy = made;
				this.#recordedBy.set(made);
				return;
			}
			this.#choice.update((current) => (current === made ? null : current));
			if (this.#committedBy === made) {
				this.#committedBy = null;
				this.#committed = null;
			}
		};
		void settle();
	}

	#openInPlace(): void {
		if (untracked(this.phase) !== 'shown') {
			this.session.openSettings();
			return;
		}
		if (!untracked(this.allInOne) && !untracked(this.expanded)) {
			this.expand();
		}
	}

	#open(): void {
		const session = this.#surface.session();
		session.expand();
		const state = untracked(this.#sessionState);
		if (state) {
			session.announce(state.slots['announce.expanded']);
		}
	}

	/** @internal */
	protected expand(event?: Event): void {
		this.warmPanel.set(true);
		this.#panelWanted.set(true);
		this.#pendingPanelFocus = readFocusModality(event);
		if (untracked(this.panelReady)) {
			this.#open();
			return;
		}
		const bar = untracked(this.barCollapsed);
		this.#warmOptionsBlock();
		const rules = bar ? (this.#loadOptionRules() ?? Promise.resolve()) : null;
		this.#cancelPendingOpen();
		this.#pendingOpen = true;
		this.#openTask = this.#pendingTasks.add();
		if (rules) {
			const openWithRules = async () => {
				await rules;
				if (this.#pendingOpen && this.#mayOpen()) {
					this.#cancelPendingOpen();
					this.#open();
				}
			};
			void openWithRules();
		}
		this.#openDeadline = setTimeout(() => {
			if (this.#pendingOpen) {
				this.#cancelPendingOpen();
				this.#open();
			}
		}, OPEN_WAIT_MS);
	}

	/** @internal */
	protected warm(): void {
		this.warmPanel.set(true);
		void this.#loadOptionRules();
		this.#warmOptionsBlock();
		warmDialog();
	}

	#optionsBlockWarmed = false;

	#warmOptionsBlock(): void {
		const template = untracked(this.scrollTemplate);
		if (
			this.#optionsBlockWarmed ||
			!template ||
			!untracked(this.barCollapsed)
		) {
			return;
		}
		this.#optionsBlockWarmed = true;
		const view = template.createEmbeddedView({});
		view.detectChanges();
		view.destroy();
	}

	#loadOptionRules(): Promise<void> | null {
		return this.#styles.whenReady(OPTION_SHEETS, untracked(this.#noStyle));
	}
}
