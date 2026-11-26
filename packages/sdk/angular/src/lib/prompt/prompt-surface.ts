/**
 * The consent prompt: a Card, Banner or Drawer that shows the same
 * content, copy and decisions in every container. The modules beside this
 * file (`card-container.ts`, `banner.ts`, `drawer-container.ts`) name the stylesheets of one
 * container each, so a page downloads only the container it renders.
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
import { commitBannerChoice, resolveOptOutState } from '@inth/sdk/engine';
import type {
	BannerCommitAction,
	PresentationAction,
	ResolvedConsentLayout,
} from '@inth/sdk/engine';
import type { EarlyConsentTap } from '@inth/sdk/runtime/page-globals';
import { replayEarlyConsentTaps } from '@inth/sdk/surface-actions';
import {
	announcementText,
	resolveBannerAllowedAnnouncement,
	resolvePrivacyChoicesBannerCopy,
	resolvePrivacyChoicesVariant,
} from '@inth/sdk/surface-state';
import type { PrivacyChoicesPromptVariant } from '@inth/sdk/surface-state';
import {
	afterMotion,
	attachLiveRegion,
	attachPageBlock,
	attachScrollFades,
	attachTopLayerTrap,
	deepActiveElement,
	restoreFocus,
} from '@inth/sdk/ui/primitives/surface';
import type { LiveRegion } from '@inth/sdk/ui/primitives/surface';
import dialogStyles from '@inth/sdk/ui/styles/components/consent-dialog';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import * as dialogSheet from '@inth/sdk/ui/styles/sheets/dialog-deferred';
import * as expandSheet from '@inth/sdk/ui/styles/sheets/expand-deferred';
import type { AllThemeKeys } from '@inth/sdk/ui/theme';
import { resolveBrandingTag, tabbableElements } from '@inth/sdk/ui/utils';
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
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';

import { ConsentManager } from '../core/consent-manager';
import { ConsentStyles, SURFACE_SCOPES } from '../core/consent-styles';
import { ConsentTheme } from '../core/consent-theme';
import { NoStyleScope, resolveNoStyle } from '../core/no-style-scope';
import { uniqueId } from '../core/unique-id';
import { registerDialogWarmer, warmDialog } from '../core/warm-dialog';
import { CategoryGroup } from '../parts/category-group';
import { ChoiceButton } from '../parts/choice-button';
import { CloseIcon } from '../parts/close-icon';
import {
	injectPhoneLayout,
	injectSurfaceSession,
	rightsBundleOf,
} from '../parts/inject-surface-session';
import { bool, cx, slotPart } from '../parts/part-class-names.model';
import { SaleRightsRow } from '../parts/sale-rights-row';
import {
	sessionCategories,
	SessionCategoryGroup,
	SessionRightsRow,
	SessionView,
} from '../parts/session-choices';
import { SurfaceDraft } from '../parts/surface-draft';
import { BrandMarkIcon } from '../shared/brand-mark-icon';
import { ConsentSession } from '../shared/consent-session';
import {
	InlineLegalLinks,
	legalLinkEntries,
	packLegalLabels,
} from '../shared/inline-legal-links';
import type { LegalLinkSelection } from '../shared/inline-legal-links';
import { SessionBinding } from '../shared/session-binding';
import type { ContainerModule, PromptSurfaceOptions } from './prompt-loaders';
import { PromptOptionsPanel } from './prompt-options-panel';
import { PromptPreferences } from './prompt-preferences';

/** Exits are 160ms; the controllers add their own slack. */
const EXIT_MS = 160;

/**
 * How long Customize waits for its options to render folded before it
 * opens without them. Longer than a warm or local load takes, short enough
 * that a slow one still answers the press.
 */
const OPEN_WAIT_MS = 200;

/**
 * The longest a contract-2 choice keeps the prompt held and out of reach
 * while core answers. Core answers at once unless it has to refresh or
 * send earlier acts first; past this the banner takes input again.
 */
const CHOICE_LIMIT_MS = 5000;

/**
 * The options' rules (`PANEL_SHEETS`), named here too so a collapsed
 * Banner can load them before it opens: it has no folded panel to open
 * from, so it opens once its rows can show with their rules.
 */
const OPTION_SHEETS = [expandSheet, dialogSheet];

const CARD_LINKS: LegalLinkSelection = ['privacyPolicy', 'cookiePolicy'];

/** The summary's actions, in order, when the banner passes no groups. */
const DEFAULT_ACTION_GROUPS: readonly (readonly PresentationAction[])[] = [
	['reject', 'accept'],
	['customize'],
];

/** The first-layer actions the summary renders as buttons. */
type SummaryAction = 'reject' | 'accept' | 'customize';

const isSummaryAction = (action: PresentationAction): action is SummaryAction =>
	action === 'reject' || action === 'accept' || action === 'customize';

/**
 * Contract 2: the envelope's footer actions, a notice's acknowledge and
 * the open choices' Save included, and `notice`: a notice's own action,
 * which leads the first layer's footer.
 */
type SessionAction = SummaryAction | 'dismiss' | 'save' | 'notice';

/** A choice pressed on the prompt, which renders as it stood until it leaves. */
interface HeldChoice {
	readonly state: SurfaceState | null;
	readonly expanded: boolean;
}

/** Text kept in another language than the surface carries its `lang` and `dir` (§5.4). */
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

/**
 * Where focus goes after a choice (BNR-06, ARCH-03): the page's "Your
 * Privacy Choices" control (`<inth-privacy-choices-link>`), the floating
 * trigger, or a `[inthConsentDialogLink]`.
 */
const RETURN_TARGETS = [
	'[data-testid="privacy-choices-link"]',
	'[data-testid="consent-dialog-trigger"]',
	'[data-testid="consent-dialog-link"]',
];

/** Move focus to "Your Privacy Choices", or leave it where it is. */
const focusReturnTarget = function focusReturnTarget(): void {
	restoreFocus({ fallbacks: RETURN_TARGETS });
};

type Phase = 'hidden' | 'shown' | 'leaving';

/**
 * The consent prompt for one container. Its own draft backs the category
 * switches, so Save records exactly what the options show.
 *
 * Loaded by the stock `<inth-consent-banner>` once a choice is owed; it
 * stays mounted after its first show, so its exit, the page announcement
 * and the focus return outlive the prompt.
 *
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { style: 'display: contents' },
	imports: [
		BrandMarkIcon,
		ChoiceButton,
		CloseIcon,
		InlineLegalLinks,
		NgTemplateOutlet,
		CategoryGroup,
		PromptOptionsPanel,
		PromptPreferences,
		SaleRightsRow,
		SessionBinding,
		SessionCategoryGroup,
		SessionRightsRow,
	],
	providers: [NoStyleScope, SessionView, SurfaceDraft],
	selector: 'inth-prompt-surface',
	template: `<!-- The page's status region outlives the prompt, so the outcome
		of a choice is read after the prompt leaves (BNR-06). It keeps its node. -->
		<div
			#pageRegion
			[attr.class]="surfaceStyles.visuallyHidden"
			data-testid="consent-banner-announcement"
		></div>
		@if (showing()) {
			<div
				#root
				[attr.class]="rootPart().className"
				[attr.style]="rootPart().style"
				[attr.data-model]="session ? null : model()"
				[attr.data-prompt]="prompt()"
				[attr.data-container]="sessionPlacement()"
				[attr.data-placement]="layout().placement"
				[attr.data-flow]="layout().flow"
				[attr.data-edge-style]="layout().edgeStyle"
				[attr.data-blocking]="layout().blocking ? 'true' : null"
				[attr.data-close]="sessionClose() ? 'true' : null"
				[attr.data-expanded]="expanded() ? 'true' : null"
				[attr.data-state]="phase() === 'leaving' ? 'closed' : 'open'"
				[attr.data-variant]="variant()"
				[attr.data-animation]="options().disableAnimation ? 'off' : null"
				data-testid="consent-banner-root"
				data-inth-surface="banner"
				[attr.dir]="sessionDir() ?? textDirection()"
				[attr.lang]="sessionLanguage()"
				[attr.inert]="phase() === 'leaving' || frozen() ? '' : null"
				[inthSessionBind]="session ? 'surface' : undefined"
			>
				@if (layout().blocking) {
					<div
						[attr.class]="
							part('consentBannerOverlay', surfaceStyles.scrim).className
						"
						[attr.style]="part('consentBannerOverlay').style"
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
					data-testid="consent-banner-shell"
				>
					@if (!allInOne()) {
						<ng-container [ngTemplateOutlet]="tagTemplate" />
					}
					<section
						#card
						[attr.class]="
							part(
								'consentBannerCard',
								surfaceStyles.card,
								containerStyles().card
							).className
						"
						[attr.style]="part('consentBannerCard').style"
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
								[attr.style]="part('consentBannerTitle').style"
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
									[attr.style]="part('consentBannerDescription').style"
									[attr.lang]="bodyText().lang"
									[attr.dir]="bodyText().dir"
									[attr.data-inth-carrier]="
										carriesFirstLayer() ? 'firstLayer' : null
									"
									[inthSessionCarrier]="
										carriesFirstLayer() ? 'firstLayer' : undefined
									"
									data-testid="consent-banner-description"
								>
									{{ description(copy().barDescription) }}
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
									[attr.style]="part('consentBannerFooter').style"
									data-testid="consent-banner-footer"
								>
									@if (notice()) {
										<ng-container
											[ngTemplateOutlet]="expandTemplate"
											[ngTemplateOutletContext]="{
												$implicit:
													options().customizeButtonText ?? copy().expandBar,
												inBar: true,
											}"
										/>
										<ng-container [ngTemplateOutlet]="okTemplate" />
									} @else {
										<ng-container
											[ngTemplateOutlet]="summaryRowTemplate"
											[ngTemplateOutletContext]="{ inBar: true }"
										/>
									}
								</div>
								<!-- Contract 2: the × ends the row, right after the actions
								     (no wrapper: the Banner's rules select it there). -->
								@if (sessionClose(); as close) {
									<ng-container
										[ngTemplateOutlet]="closeTemplate"
										[ngTemplateOutletContext]="{ $implicit: close }"
									/>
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
								[attr.style]="part('consentBannerHeader').style"
								data-testid="consent-banner-header"
							>
								<h2
									[attr.class]="
										part('consentBannerTitle', surfaceStyles.title).className
									"
									[attr.style]="part('consentBannerTitle').style"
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
									[attr.style]="part('consentBannerDescription').style"
									[attr.lang]="bodyText().lang"
									[attr.dir]="bodyText().dir"
									[attr.data-inth-carrier]="
										carriesFirstLayer() ? 'firstLayer' : null
									"
									[inthSessionCarrier]="
										carriesFirstLayer() ? 'firstLayer' : undefined
									"
									data-testid="consent-banner-description"
								>
									{{ description(copy().description) }}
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
								<!-- Contract 2: the ×, the header's last child; the header
								     puts it in its top inline-end corner. -->
								@if (sessionClose(); as close) {
									<ng-container
										[ngTemplateOutlet]="closeTemplate"
										[ngTemplateOutletContext]="{ $implicit: close }"
									/>
								}
							</div>
							@if (allInOne()) {
								<div
									[attr.class]="
										part('consentBannerExpand', containerStyles().body)
											.className
									"
									[attr.style]="part('consentBannerExpand').style"
									data-testid="consent-banner-expand-panel"
								>
									<ng-container [ngTemplateOutlet]="scrollTemplate" />
									@if (showTag()) {
										<div [attr.class]="cx(containerStyles().tagSlot)">
											<ng-container [ngTemplateOutlet]="tagTemplate" />
										</div>
									}
								</div>
							} @else {
								<div
									[attr.class]="
										part('consentBannerExpand', expandStyles.panel).className
									"
									[attr.style]="part('consentBannerExpand').style"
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
								[attr.style]="part('consentBannerFooter').style"
								data-testid="consent-banner-footer"
							>
								@if (session) {
									<!-- Contract 2: the first layer's actions (a notice's own
									action first), or settings' once a choice's options are open;
									a notice keeps its OK with them open (§4.2). -->
									<ng-container
										[ngTemplateOutlet]="summaryRowTemplate"
										[ngTemplateOutletContext]="{ inBar: false }"
									/>
								} @else if (optionsOpen()) {
									@if (notice()) {
										<ng-container [ngTemplateOutlet]="okTemplate" />
									} @else {
										<ng-container
											[ngTemplateOutlet]="actionGroupTemplate"
											[ngTemplateOutletContext]="{
												reject: copy().rejectExpanded,
												accept: copy().acceptExpanded,
											}"
										/>
										<ng-container [ngTemplateOutlet]="saveTemplate" />
									}
								} @else if (notice()) {
									<ng-container
										[ngTemplateOutlet]="expandTemplate"
										[ngTemplateOutletContext]="{
											$implicit: options().customizeButtonText ?? copy().expand,
											inBar: false,
										}"
									/>
									<ng-container [ngTemplateOutlet]="okTemplate" />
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
					[attr.class]="
						part('consentBannerTag', surfaceStyles.tag, containerStyles().tag)
							.className
					"
					[attr.style]="part('consentBannerTag').style"
					[attr.href]="tag.href"
					target="_blank"
					rel="noreferrer"
					[attr.data-branding]="tag.brand"
					data-testid="consent-banner-branding"
					><span>{{ translations().common.securedBy }}</span
					><svg
						inth-brand-mark-icon
						[mark]="tag.brand === 'inth' ? 'inth' : 'c15t'"
						[attr.class]="cx(surfaceStyles.tagMark)"
					></svg
					><span [attr.class]="cx(surfaceStyles.visuallyHidden)">{{
						tag.brand === 'inth' ? 'Inth' : 'c15t'
					}}</span></a
				>
			}
		</ng-template>
		<ng-template #scrollTemplate>
			<div
				#scroll
				[attr.class]="cx(expandStyles.scroll)"
				data-testid="consent-banner-body"
			>
				@if (session) {
					<!-- Contract 2: contract 1's options from the envelope (§4.2):
					     the rights rows, then the category group with its vendor
					     tables, loaded the same way and shown with their rules. -->
					@defer (when wantPanel(); prefetch when warmPanel()) {
						<ng-container
							inthPromptOptions
							#panel="inthPromptOptions"
							(ready)="panelReady.set(true)"
						>
							<!-- With their rules, never before. Each block asks on its
							     own: rows nested one level deeper would render a pass
							     after the panel, which then shows empty for a frame. -->
							@for (
								right of panel.sheetsReady() ? sessionRights() : [];
								track right.control.id + ':' + right.key
							) {
								<section
									inth-session-rights-row
									[surface]="'consent-banner'"
									[idPrefix]="idPrefix"
									[source]="'banner'"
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
									[source]="'banner'"
								></div>
							}
						</ng-container>
					}
				} @else {
					@defer (when wantPanel(); prefetch when warmPanel()) {
						<ng-container
							inthPromptOptions
							#panel="inthPromptOptions"
							(ready)="panelReady.set(true)"
						>
							<!-- With their rules, never before: a sheet still loading
							     would show the options unfolded. -->
							@if (panel.sheetsReady() && variant() === 'choice') {
								<div
									inth-category-group
									[idPrefix]="idPrefix"
									[testIdPrefix]="'consent-banner'"
								></div>
							} @else if (
								panel.sheetsReady() &&
								(variant() === 'us-consent' || variant() === 'notice')
							) {
								@if (panel.saleAvailable()) {
									<section
										inth-rights-row
										[idPrefix]="idPrefix"
										[testIdPrefix]="'consent-banner'"
										[uiSource]="'banner'"
										[slot]="'consentBannerRightsRow'"
									></section>
								}
								@if (variant() === 'us-consent') {
									<div
										inth-prompt-preferences
										[idPrefix]="idPrefix"
									></div>
								}
							}
						</ng-container>
					}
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
			let-label
			let-inBar="inBar"
		>
			@if (notice()) {
				<!-- The notice's rights action reads as a link, in the
				text-on-surface blue in both palettes (VIS-02). -->
				<button
					type="button"
					[attr.class]="
						part('consentBannerRightLink', surfaceStyles.rightLink).className
					"
					[attr.style]="part('consentBannerRightLink').style"
					[attr.aria-expanded]="bool(expanded())"
					[attr.aria-controls]="inBar ? null : ids.panel"
					data-action="customize"
					data-testid="consent-banner-right-link-opt-out"
					(click)="expand()"
					(focus)="warm()"
					(pointerenter)="warm()"
				>
					{{ label }}
				</button>
			} @else {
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
					{{ actionLabel('customize', options().customizeButtonText, label) }}
				</button>
			}
		</ng-template>
		<!-- Contract 2: a notice's own action (contract 1's "Do not sell or
		share" link), labelled from the pack. It opens the rights in place. -->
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
					[attr.style]="part('consentBannerRightLink').style"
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
		<!-- Contract 2: Close, when the site's presentation asks for it: the
		dialog's ×, icon only, named by the pack's \`control.close\`. -->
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
					<ng-container
						[ngTemplateOutlet]="refuseTemplate"
						[ngTemplateOutletContext]="{ $implicit: copy().reject }"
					/>
				}
				@case ('accept') {
					<ng-container
						[ngTemplateOutlet]="allowTemplate"
						[ngTemplateOutletContext]="{ $implicit: copy().accept }"
					/>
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
						[ngTemplateOutletContext]="{
							$implicit:
								options().customizeButtonText ??
								(inBar ? copy().expandBar : copy().expand),
							inBar: inBar,
						}"
					/>
				}
			}
		</ng-template>
		<ng-template
			#refuseTemplate
			let-label
		>
			<button
				inth-choice-button
				[consentAction]="'reject'"
				[earlyTap]="true"
				[primary]="primaryFor('reject', false)"
				data-testid="consent-banner-reject-button"
				[inthSessionBind]="actionControl('reject')"
				(click)="commit('refuse')"
			>
				{{ actionLabel('reject', options().rejectButtonText, label) }}
			</button>
		</ng-template>
		<ng-template
			#allowTemplate
			let-label
		>
			<button
				inth-choice-button
				[consentAction]="'accept'"
				[earlyTap]="true"
				[primary]="primaryFor('accept', false)"
				data-testid="consent-banner-accept-button"
				[inthSessionBind]="actionControl('accept')"
				(click)="commit('allow')"
			>
				{{ actionLabel('accept', options().acceptButtonText, label) }}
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
				(click)="commit('save')"
			>
				{{ actionLabel('save', undefined, copy().save) }}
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
				(click)="acknowledge()"
			>
				{{ actionLabel('dismiss', options().dismissButtonText, copy().ok) }}
			</button>
		</ng-template>
		<ng-template
			#actionGroupTemplate
			let-reject="reject"
			let-accept="accept"
		>
			<div
				[attr.class]="
					withEqualWeight(
						['reject', 'accept'],
						part(
							'consentBannerFooterSubGroup',
							surfaceStyles.actionGroup,
							containerStyles().actionGroup
						).className
					)
				"
				[attr.style]="part('consentBannerFooterSubGroup').style"
				data-testid="consent-banner-footer-sub-group"
			>
				<ng-container
					[ngTemplateOutlet]="refuseTemplate"
					[ngTemplateOutletContext]="{ $implicit: reject }"
				/>
				<ng-container
					[ngTemplateOutlet]="allowTemplate"
					[ngTemplateOutletContext]="{ $implicit: accept }"
				/>
			</div>
		</ng-template>
		<!-- The policy's first-layer actions, in the host's order and groups.
		     Every container, the collapsed Banner included, keeps the
		     groups and their consentBannerFooterSubGroup part. -->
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
						[attr.style]="part('consentBannerFooterSubGroup').style"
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
	readonly #draft = inject(SurfaceDraft);

	/** What the stock banner passes on. */
	readonly options = input.required<PromptSurfaceOptions>();
	/** The container's stylesheets and class names. */
	readonly containerModule = input.required<ContainerModule>();

	/** @internal */
	protected readonly surfaceStyles = surfaceStyles;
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

	/** Contract 2: the session the prompt renders from (§4.2). @internal */
	protected readonly session = inject(ConsentSession, { optional: true });
	/** Contract 2: the session's state now. */
	readonly #liveState = computed(() => this.session?.state() ?? null);
	/**
	 * Contract 2: the last state that had a banner. The controller drops
	 * its banner the moment the first layer is answered, so the exit renders
	 * this one, as contract 1's prompt keeps what it shows (BNR-06).
	 */
	readonly #heldState = linkedSignal<SurfaceState | null, SurfaceState | null>({
		computation: (live, previous) =>
			!live?.banner && previous?.value?.banner ? previous.value : live,
		source: this.#liveState,
	});
	/**
	 * Contract 2: a choice made here freezes the prompt as it stood when it
	 * was pressed. Recording it changes the envelope (its Reject and Accept
	 * go) and folds the options a moment before the banner is answered, and
	 * the prompt must not redraw itself on its way out.
	 */
	readonly #choice = signal<HeldChoice | null>(null);
	/** Contract 2: the state the prompt shows: the held choice's, the exit's, or the live one. */
	readonly #sessionState: Signal<SurfaceState | null> = computed(
		() => this.#choice()?.state ?? this.#heldState()
	);
	/**
	 * Contract 2: Customize opens the session's settings in place. The
	 * choice that closes them answers the banner, which leaves as it is
	 * shown: nothing folds first.
	 *
	 * @internal
	 */
	protected readonly bannerHost: SurfaceHost = {
		closeSettings: () => undefined,
		openSettings: () => this.#openInPlace(),
	};

	/** @internal */
	protected readonly idPrefix = uniqueId('inth-pc');
	/** @internal */
	protected readonly ids = {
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
		// The exit keeps the layout it showed with, too: an answered first
		// layer resolves another (a notice never blocks; what follows it may).
		const shown = this.#sessionState();
		const container =
			shown && shown !== this.#liveState() && shown.layout
				? shown.layout
				: this.options().container;
		return this.#phone() ? container.phone : container.desktop;
	});
	/** @internal */
	protected readonly variant = computed((): PrivacyChoicesPromptVariant => {
		const state = this.#sessionState();
		if (state) {
			// Contract 2: the banner's own view, which delivery does not change.
			const shown = state.banner?.view.envelope ?? state.envelope;
			return shown?.firstLayer === 'notice' ? 'notice' : 'choice';
		}
		// The effective model: an `iab` rule whose vendor list is
		// unavailable falls back to the standard opt-in prompt.
		return resolvePrivacyChoicesVariant({
			...this.#consent.snapshot().policyRule,
			model: this.#consent.model(),
		});
	});
	/**
	 * The early-tap script records these with a tap, so a replay against
	 * another model or prompt than the one the visitor saw is dropped
	 * (`stillApplies` in core's `early-taps`).
	 *
	 * @internal
	 */
	protected readonly model = computed(() => this.#consent.model());
	/** @internal */
	protected readonly prompt = computed(
		() =>
			// Contract 2: the banner envelope's hash, which an early tap must
			// match (§2.5 rule 2).
			this.#sessionState()?.banner?.view.envelope.hash ??
			this.#consent.snapshot().policyRule.prompt
	);
	/**
	 * Contract 2: the envelope's container on desktop, as its placement
	 * (`card-start`, `drawer-end`…), for `data-container`.
	 *
	 * @internal
	 */
	protected readonly sessionPlacement = computed(
		() => this.#sessionState()?.layout?.desktop.placement ?? null
	);
	/** Contract 2: the surface's language and direction (§5.4). @internal */
	protected readonly sessionLanguage = computed(
		() => this.#sessionState()?.text.language ?? null
	);
	/** @internal */
	protected readonly sessionDir = computed(
		() => this.#sessionState()?.text.dir ?? null
	);
	/** Contract 2: the legal links' URLs from the session (`/init`), over the host's. @internal */
	protected readonly sessionUrls = computed(() =>
		this.#sessionState() ? this.session?.session.view?.legalLinks : undefined
	);
	/** Contract 2: the legal links' labels from the pack. @internal */
	protected readonly packLegal = computed(() => {
		const state = this.#sessionState();
		return state ? packLegalLabels(state) : undefined;
	});
	readonly #activeUI = computed(() => this.#consent.activeUI() ?? 'none');
	readonly #wantsShow = computed(() => {
		const state = this.#liveState();
		if (state) {
			// Contract 2: once per page and policy, until answered (§4.3).
			return state.banner !== null && this.#activeUI() !== 'dialog';
		}
		return (
			this.#consent.hasConsentUi() &&
			this.#activeUI() === 'banner' &&
			this.options().models.includes(this.#consent.model()) &&
			this.variant() !== 'none'
		);
	});
	/** No motion to play: the exit is instant. */
	readonly #instant = computed(() => this.options().disableAnimation);

	/**
	 * Follows the kernel. Opening the dialog removes the prompt at once,
	 * even mid-exit (PERM-05); any other end plays the exit, unless there
	 * is no motion to play.
	 *
	 * @internal
	 */
	protected readonly phase = linkedSignal<
		{ wantsShow: boolean; activeUI: string; instant: boolean },
		Phase
	>({
		computation: (source, previous) => {
			const phase = previous?.value ?? (source.wantsShow ? 'shown' : 'hidden');
			if (source.wantsShow) {
				return 'shown';
			}
			if (phase === 'shown') {
				return source.activeUI === 'dialog' || source.instant
					? 'hidden'
					: 'leaving';
			}
			if (phase === 'leaving' && source.activeUI === 'dialog') {
				return 'hidden';
			}
			return phase;
		},
		source: () => ({
			activeUI: this.#activeUI(),
			instant: this.#instant(),
			wantsShow: this.#wantsShow(),
		}),
	});

	/** @internal */
	protected readonly allInOne = computed(
		() => this.layout().flow === 'all-in-one'
	);
	/**
	 * The options as the surface session shows them, kept through the exit
	 * (BNR-06): recording a choice folds them, and under contract 2 a
	 * moment before the banner is answered.
	 */
	readonly #heldExpanded = linkedSignal<
		{ wantsShow: boolean; expanded: boolean },
		boolean
	>({
		computation: ({ wantsShow, expanded }, previous) =>
			wantsShow || previous === undefined ? expanded : previous.value,
		source: () => ({
			expanded: this.#surface.state().expanded,
			wantsShow: this.#wantsShow(),
		}),
	});
	/** @internal */
	protected readonly expanded = computed(
		() =>
			!this.allInOne() &&
			(this.#choice()?.expanded ??
				(this.#wantsShow()
					? this.#surface.state().expanded
					: this.#heldExpanded()))
	);
	/**
	 * Contract 2: a choice is in flight. The prompt takes no input until
	 * core answers it (PERM-05).
	 *
	 * @internal
	 */
	protected readonly frozen = computed(
		() => this.#choice() !== null && this.#wantsShow()
	);
	/** @internal */
	protected readonly barCollapsed = computed(
		() => this.layout().type === 'banner' && !this.expanded()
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
	/** The options load with Customize, or at once in a side Drawer. @internal */
	protected readonly wantPanel = computed(
		() => this.#panelWanted() || this.optionsOpen()
	);
	/** Customize was hovered or focused, or the dialog warmed. @internal */
	protected readonly warmPanel = signal(false);
	/** @internal */
	protected readonly panelReady = signal(false);
	/**
	 * Contract 1's notice footer. Under contract 2 the envelope's actions
	 * and links render instead.
	 *
	 * @internal
	 */
	protected readonly notice = computed(
		() => !this.session && this.variant() === 'notice'
	);
	/**
	 * Contract 2: the footer that shows. A notice keeps its first layer's
	 * (OK) with its options open, as contract 1 does; a choice's open
	 * options take the settings footer.
	 */
	readonly #footerLayer = computed((): 'first' | 'settings' =>
		this.optionsOpen() && this.variant() !== 'notice' ? 'settings' : 'first'
	);
	/** Contract 2: a notice's own action, labelled from the pack (`panelNoticeAction`). @internal */
	protected readonly sessionNotice = computed(() => {
		const state = this.#sessionState();
		return state ? panelNoticeAction(state) : null;
	});
	/** Contract 2: the banner's Close, when the envelope offers one (`panelClose`). @internal */
	protected readonly sessionClose = computed(() => {
		const state = this.#sessionState();
		return state ? panelClose(state) : null;
	});
	/** Contract 2: the rights rows the options show, one per right. @internal */
	protected readonly sessionRights = computed(() => {
		const state = this.#sessionState();
		return state ? envelopePanel(state, 'banner').rights : [];
	});
	/** Contract 2: whether the options show the category group. @internal */
	protected readonly sessionCategoriesShown = computed(
		() => sessionCategories(this.#sessionState(), 'consent-banner').length > 0
	);
	/**
	 * The policy's first-layer actions, in the host's order and groups. A
	 * notice's "Your Privacy Choices" is the opt-out right, not an action,
	 * so it stays.
	 *
	 * @internal
	 */
	protected readonly summaryGroups = computed(
		(): readonly (readonly SessionAction[])[] => {
			const footer = this.#sessionFooter();
			if (this.session) {
				// Contract 2: the banner's footer, or settings' once a choice's
				// options are open. Customize opens them in place, so the open
				// options leave it out, and so does a notice, whose own action
				// leads its footer until they open. Save belongs to the open
				// options.
				const settings = this.#footerLayer() === 'settings';
				const noticeVariant = this.variant() === 'notice';
				const groups = (footer?.actionGroups ?? [])
					.map((group) =>
						group.filter((action): action is Exclude<SessionAction, 'notice'> =>
							settings
								? action === 'reject' ||
									action === 'accept' ||
									action === 'save'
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
			return (this.options().actionGroups ?? DEFAULT_ACTION_GROUPS)
				.map((group) => group.filter(isSummaryAction))
				.filter((group) => group.length > 0);
		}
	);
	/** Contract 2: the footer that shows, the banner's or settings'. */
	readonly #sessionFooter = computed(() => {
		const state = this.#sessionState();
		if (!state) {
			return null;
		}
		return this.#footerLayer() === 'settings'
			? state.settings
			: (state.banner?.footer ?? null);
	});
	/** Contract 2: core refused a choice made in a view that has since changed. @internal */
	protected readonly sessionStale = computed(
		() => this.#sessionState()?.staleNote ?? null
	);
	/**
	 * Contract 2: the first layer's text as the banner opened, the pack's
	 * only: no input replaces it.
	 */
	readonly #shownText = (which: 'title' | 'body') =>
		computed((): ShownText => {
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
	/** Contract 2: the first layer's text, which delivers its notice once seen (§4.6). @internal */
	protected readonly carriesFirstLayer = computed(
		() => (this.#sessionState()?.banner?.body ?? null) !== null
	);
	/** @internal */
	protected readonly heading = computed(() =>
		this.session
			? (this.titleText().text ?? '')
			: (this.options().heading ?? this.copy().title)
	);
	/** @internal */
	protected readonly textDirection = computed(() =>
		getTextDirection(this.#consent.translations()?.language)
	);

	readonly #bundle = computed(() =>
		rightsBundleOf(this.#consent.snapshot(), this.#consent.ɵoptOutReceiptData())
	);
	readonly #gpc = computed(
		() => resolveOptOutState(this.#consent.snapshot()).lock === 'gpc-active'
	);
	/** @internal */
	protected readonly copy = computed(() =>
		resolvePrivacyChoicesBannerCopy(this.translations(), {
			bundle: this.#bundle(),
			gpc: this.#gpc(),
			variant: this.variant(),
		})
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
	/**
	 * Whether the provider has any of the links to show. Without one the
	 * links' element stays out, as React's renders nothing.
	 *
	 * @internal
	 */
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

	/** @internal */
	protected readonly showTag = computed(() => !this.options().hideBranding);
	readonly #hostname = signal<string | undefined>(undefined);
	/** @internal */
	protected readonly tag = computed(() =>
		this.showTag()
			? resolveBrandingTag({
					branding: this.#consent.branding(),
					hostname: this.#hostname(),
					noStyle: true,
					styles: {},
					surface: 'banner',
				})
			: null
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

	/** A choice was made here: release, announce and return focus as the prompt leaves. */
	#committed: string | null = null;
	/**
	 * Contract 2: the hold of the press `#committed` speaks for, until core
	 * has answered it. A press core refuses takes back only its own
	 * announcement; one still unanswered announces nothing, however the
	 * prompt came to leave.
	 */
	#committedBy: HeldChoice | null = null;
	/** Contract 2: the hold of the last press core recorded: its announcement may run. */
	readonly #recordedBy = signal<HeldChoice | null>(null);
	/** Contract 2: the button a held press was made with, for focus if core refuses it. */
	#pressedWith: HTMLElement | null = null;
	/** Customize was pressed before its options rendered: they open once they have. */
	#pendingOpen = false;
	/** Opens them anyway once the wait is over, so a slow load still answers the press. */
	#openDeadline: ReturnType<typeof setTimeout> | undefined;
	/** The app is not stable while a press waits to open the options. */
	readonly #pendingTasks = inject(PendingTasks);
	#openTask: (() => void) | undefined;
	#pendingPanelFocus = false;
	/** Folding the options returns focus to Customize once it renders again. */
	#pendingExpandFocus = false;
	#pageRegionController: LiveRegion | null = null;

	constructor() {
		// The parts under the prompt read the state it renders: the held one
		// while it animates out.
		if (this.session) {
			inject(SessionView).follow(this.#sessionState);
		}
		// Before the first paint, and again when `noStyle` turns off.
		effect(() => {
			this.#styles.ensure(
				this.containerModule().sheets,
				this.#noStyle(),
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
		}
		this.#followExit();
		// Before the commit's focus return: render effects run in the order
		// they are made, and a blocking prompt must release the page before
		// focus moves onto it, or the focus lands on an inert control.
		this.#followBlocking();
		this.#followCommit();
		this.#followEscape();
		this.#followFocus();
		this.#followPendingOpen();
		this.#followHold();
		this.#followSessionChoices();
		// All-in-one has nothing to fold. An expansion left from the phone
		// Drawer would reopen when the viewport narrows again, and Escape
		// would spend a press folding it with no Customize to focus (PERM-13).
		effect(() => {
			if (!this.allInOne()) {
				return;
			}
			this.#pendingExpandFocus = false;
			if (this.#surface.state().expanded) {
				untracked(() => this.#surface.session().collapse());
			}
		});
		// The options load with Customize; warm them with the dialog's idle
		// warming while the prompt shows.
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
		// Scroll-edge fades (LAY-08) on whichever scroll area shows.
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

	/**
	 * The description: the input, else `fallback`; under contract 2 the
	 * pack's first layer only.
	 *
	 * @internal
	 */
	protected description(fallback: string): string {
		return this.session
			? (this.bodyText().text ?? '')
			: (this.options().description ?? fallback);
	}

	/** Contract 2: the banner footer's control for `action`. @internal */
	protected firstControl(action: SurfaceAction): string | undefined {
		return this.#sessionState()?.banner?.footer.controls[action];
	}

	/** Contract 2: the settings footer's control for `action`; Save is the draft's. @internal */
	protected settingsControl(action: 'reject' | 'accept' | 'save') {
		const id = this.#sessionState()?.settings?.controls[action];
		return id === SAVE_CONTROL ? undefined : id;
	}

	/** Contract 2: the control Reject or Accept presses: settings' once the choices are open. @internal */
	protected actionControl(action: 'reject' | 'accept'): string | undefined {
		return this.#footerLayer() === 'settings'
			? this.settingsControl(action)
			: this.firstControl(action);
	}

	/**
	 * A button's text: the input, else the stock copy; under contract 2 the
	 * pack's label for the control the button presses, and nothing else.
	 *
	 * @internal
	 */
	protected actionLabel(
		action: SurfaceAction,
		own: string | undefined,
		fallback: string
	): string {
		const state = this.#sessionState();
		if (!state) {
			return own ?? fallback;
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

	/**
	 * Whether an action looks primary: under contract 2 the envelope's
	 * primaries decide, and every action of a `weight: 'equal'` group takes
	 * the group lead's look (§4.6).
	 *
	 * @internal
	 */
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

	/** Contract 2: a group holding an equal-weight action gets the shared sizing rule (§4.6). @internal */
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

	/** A part's class and style, with its theme slot. @internal */
	protected part(key: AllThemeKeys, ...base: (string | undefined)[]) {
		return slotPart(key, this.#theme.theme(), this.#noStyle(), ...base);
	}

	/**
	 * A tap on the server-rendered prompt before the app hydrated, which the
	 * script `provideInthServer()` adds held. From the first browser render
	 * this prompt's own handlers work: stop the script and replay the tap
	 * through them once the runtime has started, so a choice commits
	 * through this prompt's plan and Customize opens the options in place.
	 * A choice records the time of the tap.
	 */
	#replayEarlyTaps(): void {
		let stop: (() => void) | undefined;
		const { session } = this;
		afterNextRender(() => {
			// Under a session a tap replays only on the banner of the envelope
			// it was made on.
			stop = session
				? session.replayEarlyTaps(this.bannerHost)
				: replayEarlyConsentTaps(this.#consent.kernel(), {
						act: (tap) => this.#replayTap(tap),
						categories: () => this.#consent.consentCategories(),
						started: () => this.#consent.runtime.started,
					});
		});
		inject(DestroyRef).onDestroy(() => stop?.());
	}

	#replayTap(tap: EarlyConsentTap): void {
		if (tap.action === 'accept') {
			this.commit('allow', tap.at);
		} else if (tap.action === 'reject') {
			this.commit('refuse', tap.at);
		} else if (tap.action === 'dismiss') {
			this.acknowledge(tap.at);
		} else if (tap.action === 'customize' && !untracked(this.allInOne)) {
			this.expand();
		}
	}

	/** The exit plays out, then the prompt unmounts. */
	#followExit(): void {
		afterRenderEffect((onCleanup) => {
			if (this.phase() !== 'leaving') {
				return;
			}
			const root = this.root()?.nativeElement;
			if (!root) {
				untracked(() => this.phase.set('hidden'));
				return;
			}
			onCleanup(
				afterMotion(
					root.querySelector('*') ?? root,
					() => this.phase.set('hidden'),
					{
						duration: EXIT_MS,
						reducedMotion: untracked(this.#instant),
					}
				)
			);
		});
	}

	/**
	 * After a choice: the page is released, the outcome is announced in the
	 * page's status region, and focus moves to "Your Privacy Choices"
	 * (BNR-06). Not when the dialog took over.
	 */
	#followCommit(): void {
		afterRenderEffect(() => {
			const phase = this.phase();
			const activeUI = this.#activeUI();
			const recordedBy = this.#recordedBy();
			if (
				phase === 'shown' ||
				this.#committed === null ||
				// Contract 2: core has not answered the press yet (the prompt
				// left for another reason). It speaks once it is recorded.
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

	/**
	 * Blocking (BNR-13): the shell, card and tag together, is the modal
	 * boundary (PERM-08). Focus moves to the card and stays in the shell.
	 */
	#followBlocking(): void {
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

	/**
	 * Escape folds the options or closes a confirmation, never the prompt
	 * (PERM-03, PERM-15). A render hook, so the server, which has no page to
	 * listen on, never runs it.
	 */
	#followEscape(): void {
		afterRenderEffect((onCleanup) => {
			// A prompt whose choice is in flight takes no input, this key
			// included: the listener is the document's, which `inert` on the
			// prompt does not reach.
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
				// Customize is still waiting for its options: Escape takes it back.
				if (this.#pendingOpen && (blocking || focusInside)) {
					this.#cancelPendingOpen();
					event.preventDefault();
					return;
				}
				// Contract 2: the rights row's open confirmation closes first, as
				// contract 1's does (PERM-15). The lift stays unconfirmed.
				if (
					this.session &&
					untracked(this.#liveState)?.confirm &&
					(blocking || focusInside)
				) {
					this.session.cancelLift();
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

	#followFocus(): void {
		// The first control of the options takes focus once they render. The
		// panel's own rules arrive with it, and its content becomes visible
		// as they apply; try again for a few frames until it can take focus.
		afterRenderEffect((onCleanup) => {
			if (!(this.expanded() && this.panelReady() && this.#pendingPanelFocus)) {
				return;
			}
			this.#pendingPanelFocus = false;
			let frames = 0;
			let handle = 0;
			const focusFirst = () => {
				const scroll = this.scroll()?.nativeElement;
				const first = scroll ? tabbableElements(scroll)[0] : undefined;
				first?.focus({ preventScroll: true });
				if (!first || document.activeElement !== first) {
					frames += 1;
					if (frames < 20) {
						handle = requestAnimationFrame(focusFirst);
					}
				}
			};
			focusFirst();
			onCleanup(() => cancelAnimationFrame(handle));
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

	/**
	 * Contract 2: the options show while the prompt does. Showing them
	 * loads the wording formatter; folding them without Save drops the
	 * draft (§3.4: nothing is recorded).
	 */
	#followSessionChoices(): void {
		const { session } = this;
		if (!session) {
			return;
		}
		let wereShown = false;
		effect(() => {
			const wantsShow = this.#wantsShow();
			const shown = wantsShow && this.optionsOpen();
			untracked(() => {
				if (shown) {
					session.settingsOpened();
				} else if (wereShown && wantsShow) {
					session.dropDraft();
				}
			});
			wereShown = shown;
		});
	}

	/**
	 * Contract 2: a hold belongs to the banner its choice was made on. One
	 * that shows again before the exit ends (a new policy asks again), or
	 * another policy's banner that replaced it, starts clean and takes
	 * input; the same banner redrawn (an earlier press came back stale)
	 * keeps a later press's hold. A hold has a limit, so a banner never
	 * stays out of reach, and one core refused gives focus back to the
	 * button that made it. The exit over, nothing renders the held state.
	 */
	#followHold(): void {
		if (!this.session) {
			return;
		}
		effect(() => {
			const choice = this.#choice();
			const live = this.#liveState()?.banner ?? null;
			const phase = this.phase();
			const wantsShow = this.#wantsShow();
			if (
				choice !== null &&
				((wantsShow && phase === 'leaving') ||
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
					if (!now?.banner && this.#heldState() !== now) {
						this.#heldState.set(now);
					}
				});
			}
		});
		// A banner that was replaced says nothing for a press the old one
		// never answered here.
		let lastPolicy: string | undefined;
		effect(() => {
			const banner = this.#liveState()?.banner ?? null;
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
			// Focus went nowhere while the prompt was out of reach: the page's
			// body, or the host of the shadow root the prompt is in.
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
				// The button, or the card when the refusal redrew it away.
				(pressed.isConnected
					? pressed
					: untracked(this.card)?.nativeElement
				)?.focus({ preventScroll: true });
			}
		});
	}

	/**
	 * Customize was pressed before its options rendered: once they have,
	 * folded, they open, so the height animates from the folded panel to
	 * the rows. Opened at once, the panel would jump to its full height when
	 * its rules arrive.
	 */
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
				// The folded panel needs a computed style before it opens, or
				// the browser has nothing to animate from.
				void folded?.offsetHeight;
				// Its rules arrived with its rows, so the browser has just
				// started to animate from the unstyled panel to the folded one
				// (the rows fading out). End those transitions at once: the
				// panel opens from folded, its rows fading in as the height
				// grows. Only transitions: an animation a site runs inside the
				// options is its own, and one that never ends cannot be
				// finished.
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
		// A pending open ends with the prompt: one that left, gave way to the
		// dialog or now shows its options from the start opens nothing later.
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
	protected commit(action: BannerCommitAction, actionAt?: number): void {
		if (this.session) {
			const shown = {
				allow: 'accept',
				refuse: 'reject',
				save: 'save',
			} as const;
			this.#sessionAct(shown[action]);
			return;
		}
		const { plan } = commitBannerChoice(this.#consent.kernel(), action, {
			actionAt,
			draft: action === 'save' ? this.#draft.draft() : undefined,
			uiSource: 'banner',
		});
		const copy = this.copy();
		let message = copy.saved;
		if (action === 'refuse') {
			message = copy.rejected;
		} else if (plan.keptOff !== null) {
			message = resolveBannerAllowedAnnouncement(this.translations(), {
				bundle: this.#bundle(),
				gpc: plan.keptOff === 'gpc',
			});
		}
		this.#committed = message;
	}

	/** @internal */
	protected acknowledge(actionAt?: number): void {
		if (this.session) {
			this.#sessionAct('dismiss');
			return;
		}
		this.#committed = '';
		this.#surface.session().commit();
		void this.#consent.dismissNotice(
			actionAt === undefined ? undefined : { actionAt }
		);
	}

	/**
	 * Customize: under contract 2 the envelope's action, which opens the
	 * choices in place through {@link bannerHost}.
	 *
	 * @internal
	 */
	protected customize(): void {
		if (this.session) {
			this.#sessionAct('customize');
			return;
		}
		this.expand();
	}

	/**
	 * Contract 2: a notice's own action opens the rights in place; the
	 * settings link also records its press, as Customize does.
	 *
	 * @internal
	 */
	protected pressNotice(): void {
		if (untracked(this.sessionNotice)?.kind === 'settings') {
			this.#sessionAct('customize');
			return;
		}
		this.expand();
	}

	/**
	 * Contract 2: Close, only when the site's presentation asks for it. It
	 * ends the prompt as the pack says closing does, with nothing to
	 * announce, and the prompt leaves as it stands.
	 *
	 * @internal
	 */
	protected closeNow(): void {
		const actions = untracked(this.#sessionState)?.banner?.actions;
		if (!actions) {
			return;
		}
		this.#heldUntil('', () => actions.closed());
	}

	/**
	 * Contract 2: a footer action through the bound action set of the state
	 * the prompt shows. The first layer's press the banner's controls; the
	 * open options' are settings', recorded as the banner's (§4.2). A choice
	 * holds the prompt as it stands until core answers it.
	 */
	#sessionAct(action: SurfaceAction): void {
		const state = untracked(this.#sessionState);
		if (!state) {
			return;
		}
		const layer = action === 'save' ? 'settings' : untracked(this.#footerLayer);
		const actions =
			layer === 'first'
				? (state.banner?.actions ?? state.actions)
				: state.actions.as('banner');
		if (action === 'customize') {
			actions.act(action, this.bannerHost);
			return;
		}
		let said = state.slots['announce.saved'];
		if (action === 'reject') {
			said = state.slots['announce.rejected'];
		} else if (action === 'dismiss') {
			said = '';
		}
		this.#heldUntil(said, () => actions.acted(action, this.bannerHost));
	}

	/** A choice was pressed: hold the prompt as it stands, and open nothing after it. */
	#hold(): HeldChoice {
		this.#cancelPendingOpen();
		const made: HeldChoice = {
			expanded: untracked(this.expanded),
			state: untracked(this.#sessionState),
		};
		this.#choice.set(made);
		return made;
	}

	/**
	 * Contract 2: holds the prompt as it stands from a press until core has
	 * answered it (`answer` resolves whether it was recorded). `said` is
	 * what the press announces once recorded (`''`: nothing).
	 */
	#heldUntil(said: string, answer: () => Promise<boolean>): void {
		const made = this.#hold();
		this.#committed = said;
		this.#committedBy = made;
		// The button itself, inside a shadow root too. A click that did not
		// focus its button (a pointer in Safari) has none to return to.
		const pressed = deepActiveElement(document);
		this.#pressedWith =
			pressed instanceof HTMLElement &&
			untracked(this.root)?.nativeElement.contains(pressed)
				? pressed
				: null;
		const settle = async () => {
			// Recorded, it ends the banner, which leaves as it is held. Refused
			// (the view changed under it) or failed, the banner stays, shows
			// what it has now and has nothing to announce.
			let recorded = false;
			try {
				recorded = await answer();
			} catch {
				recorded = false;
			}
			if (recorded) {
				// Answered: the prompt leaves on this press, so it says this
				// press's words, even if a later press is still in flight.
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

	/** Contract 2: the choices open in place, or settings when the prompt is gone. */
	#openInPlace(): void {
		const { session } = this;
		if (!session) {
			return;
		}
		if (untracked(this.phase) !== 'shown') {
			session.openSettings();
			return;
		}
		if (!untracked(this.allInOne) && !untracked(this.expanded)) {
			this.expand();
		}
	}

	/** Opens the options and says so. */
	#open(): void {
		const session = this.#surface.session();
		session.expand();
		const state = untracked(this.#sessionState);
		session.announce(
			state ? state.slots['announce.expanded'] : untracked(this.copy).expanded
		);
	}

	/** @internal */
	protected expand(): void {
		this.warmPanel.set(true);
		this.#panelWanted.set(true);
		this.#pendingPanelFocus = true;
		if (untracked(this.panelReady)) {
			this.#open();
			return;
		}
		// A collapsed Banner has no folded panel: opening it swaps its row
		// for the header and the options. It opens once their rules are in
		// the page, so the options never show empty first.
		const bar = untracked(this.barCollapsed);
		this.#warmOptionsBlock();
		// (Its options' block resolves on the next turn, so it opens there
		// too: the rows render with the header, never after it.)
		const rules = bar ? (this.#loadOptionRules() ?? Promise.resolve()) : null;
		// The options and the rules that fold them arrive with their chunk.
		// They open once they have rendered folded (`#followPendingOpen`). A
		// load that takes longer than the wait opens as it used to, so the
		// press is answered.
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

	/**
	 * A collapsed Banner has no options block until it opens, and Angular
	 * renders a `@defer` block's content a pass after the block until its
	 * dependencies have loaded once: the first open would show the header
	 * over an empty panel for a frame. Loading them once, from a view that
	 * is never attached, lets that first open render the rows with it.
	 */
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

	/** Puts the options' rules in the page; `null` once they are. */
	#loadOptionRules(): Promise<void> | null {
		return this.#styles.whenReady(OPTION_SHEETS, untracked(this.#noStyle));
	}
}
