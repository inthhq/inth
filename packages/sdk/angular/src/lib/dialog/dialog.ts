/**
 * The consent dialog ("Your Privacy Choices"): one column whose body is the
 * only scroller, the statutory rights on its first view, the receipt, and
 * Preferences; in the EU, the cookie categories and a staged Save. On
 * phone, Preferences and EU vendor lists open as nested sheets, at most
 * two layers; desktop uses accordions only.
 *
 * @packageDocumentation
 */

import { NgTemplateOutlet } from '@angular/common';
import type { ElementRef } from '@angular/core';
import {
	afterRenderEffect,
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	input,
	linkedSignal,
	output,
	signal,
	untracked,
	viewChild,
} from '@angular/core';
import {
	commitDialogChoice,
	MAIN_LAYER,
	resolveSaleRight,
} from '@inth/sdk/engine';
import type {
	AllConsentNames,
	BannerCommitAction,
	LegalLinks,
} from '@inth/sdk/engine';
import { showConsentSurface } from '@inth/sdk/surface-actions';
import {
	announcementText,
	resolveCategoryTitle,
	resolveConsentPresentation,
	resolvePreferencesRowCopy,
	resolvePrivacyChoicesDialogCopy,
	resolvePrivacyChoicesRegime,
	resolveVendorTableCopy,
} from '@inth/sdk/surface-state';
import {
	attachBackdropGuard,
	attachPageBlock,
	attachScrollFades,
	attachTopLayerTrap,
	deepActiveElement,
	restoreFocus,
	revealDisclosure,
	scheduleReveal,
} from '@inth/sdk/ui/primitives/surface';
import styles from '@inth/sdk/ui/styles/components/consent-dialog';
import {
	envelopePanel,
	panelVendorSheet,
} from '@inth/sdk/ui/utils/envelope-primitives';
import { SESSION_CLASSES } from '@inth/sdk/ui/utils/envelope-styles';
import type { SurfaceAction } from '@inth/sdk/ui/utils/envelope-surface';
import { SAVE_CONTROL } from '@inth/sdk/ui/utils/envelope-surface';
import type { SurfaceSlot } from '@inth/sdk/ui/utils/surface-slots';
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';

import { ConsentManager } from '../core/consent-manager';
import { ConsentStyles, SURFACE_SCOPES } from '../core/consent-styles';
import { ConsentTheme } from '../core/consent-theme';
import { NoStyleScope, resolveNoStyle } from '../core/no-style-scope';
import { uniqueId } from '../core/unique-id';
import { AdvertisingRow, CategoryGroup } from '../parts/category-group';
import type { OpenVendorsRequest } from '../parts/category-group';
import { CheckIcon } from '../parts/check-icon';
import { ChevronIcon } from '../parts/chevron-icon';
import { ChoiceButton } from '../parts/choice-button';
import {
	injectPhoneLayout,
	injectSurfaceSession,
} from '../parts/inject-surface-session';
import { bool, cx, foldSlots, slotPart } from '../parts/part-class-names.model';
import { takeReceiptFocus } from '../parts/request-receipt-focus';
import { RightsReceipt } from '../parts/rights-receipt';
import { hasSaleRight, SaleRightsRow } from '../parts/sale-rights-row';
import {
	sessionCategories,
	SessionCategoryGroup,
	SessionRightsRow,
	SessionView,
} from '../parts/session-choices';
import { SurfaceDraft } from '../parts/surface-draft';
import { ConsentSession } from '../shared/consent-session';
import {
	legalLinkEntries,
	packLegalLabels,
} from '../shared/inline-legal-links';
import { SessionBinding } from '../shared/session-binding';
import { DialogLayer } from './dialog-layer';
import { DIALOG_SHEETS } from './dialog-sheets';

/** Which of the provider's legal links the dialog shows (`ConsentDialogLegalLinks`). */
type ConsentDialogLegalLinks = readonly (keyof LegalLinks)[] | null;

/** The "Saved" cue stays this long, on a timer, not an animation (MOT-03). */
const CUE_MS = 1700;
/** A closing sheet animates out this long, inert (NEST-03). */
const SHEET_EXIT_MS = 160;
/** The opener key of the Preferences row. */
const PREFERENCES_OPENER = 'preferences';
const PREFERENCES_SHEET = 'preferences';
const VENDOR_SHEET_PREFIX = 'vendors:';

/** Contract 2: the settings actions the dialog footer renders, as React's. */
const SESSION_ACTIONS: ReadonlySet<SurfaceAction> = new Set([
	'accept',
	'reject',
	'save',
]);
/**
 * Where focus goes when the dialog's opener is gone (FOC-03): "Your
 * Privacy Choices", the floating trigger, then a `[inthConsentDialogLink]`.
 */
const RETURN_TARGETS = [
	'[data-testid="privacy-choices-link"]',
	'[data-testid="consent-dialog-trigger"]',
	'[data-testid="consent-dialog-link"]',
];

/** How many frames to wait for a returning banner, which may still be loading. */
const BANNER_RETURN_FRAMES = 60;

/** Focus the banner card once it renders again. */
const focusReturningBanner = function focusReturningBanner(): void {
	let frames = 0;
	const attempt = () => {
		const card = document.querySelector<HTMLElement>(
			'[data-testid="consent-banner-card"]'
		);
		if (card) {
			card.focus({ preventScroll: true });
			return;
		}
		frames += 1;
		if (frames < BANNER_RETURN_FRAMES) {
			requestAnimationFrame(attempt);
		}
	};
	requestAnimationFrame(attempt);
};

/** The sheet showing, kept while it animates out. */
interface ShownSheet {
	readonly id: string;
	readonly closing: boolean;
}

/**
 * The consent dialog's body with its own preference draft, so the EU's
 * switches stay staged until Save (EU-02) and the US's apply one by one.
 * Loaded by `<inth-consent-dialog>` when it opens.
 *
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { style: 'display: contents' },
	imports: [
		AdvertisingRow,
		CategoryGroup,
		CheckIcon,
		ChevronIcon,
		ChoiceButton,
		NgTemplateOutlet,
		DialogLayer,
		RightsReceipt,
		SaleRightsRow,
		SessionBinding,
		SessionCategoryGroup,
		SessionRightsRow,
	],
	providers: [NoStyleScope, SessionView, SurfaceDraft],
	selector: 'inth-consent-dialog-body',
	template: `@if (isOpen()) {
			<div
				#backdrop
				[attr.class]="rootPart().className"
				[attr.style]="rootPart().style"
				[attr.data-animation]="animationOff() ? 'off' : null"
				[attr.data-edge-style]="edgeStyle()"
				[attr.data-regime]="eu() ? 'eu' : 'us'"
				[attr.data-layout]="phone() ? 'phone' : 'desktop'"
				data-testid="consent-dialog-root"
				data-inth-surface="dialog"
				[attr.dir]="sessionDir() ?? textDirection()"
				[attr.lang]="sessionLanguage()"
				[inthSessionBind]="session ? 'surface' : undefined"
			>
				<section
					inth-dialog-layer
					#main
					[idPrefix]="prefix + '-main'"
					[title]="title()"
					[intro]="intro()"
					[closeLabel]="closeLabel()"
					[footer]="session && eu() ? sessionFooter : mainFooter"
					[status]="mainStatus()"
					[nested]="false"
					[top]="!sheetOpen()"
					[depth]="sheetOpen() ? 1 : 0"
					[eu]="eu()"
					(closed)="close()"
				>
					@if (session) {
						<!-- Contract 2: contract 1's rights rows first (Opt out / Allow,
						     the two-step lift as their confirmation), then its category
						     group with the vendor tables, from the envelope (§4.2). With
						     both, each section takes the pack's heading. -->
						@if (sessionSections()) {
							<h3
								[attr.class]="cx(styles.rightTitle)"
								data-testid="consent-dialog-heading-rights"
							>
								{{ sessionSlot('dialog.heading.rights') }}
							</h3>
						}
						@for (
							right of sessionRights();
							track right.control.id + ':' + right.key
						) {
							<section
								inth-session-rights-row
								[surface]="'consent-dialog'"
								[idPrefix]="prefix + '-main'"
								[right]="right"
								[slot]="'consentDialogRightsRow'"
								[inthSessionBind]="right.control.id"
								(recorded)="showCue()"
							></section>
						}
						@if (sessionSections()) {
							<h3
								[attr.class]="cx(styles.rightTitle)"
								data-testid="consent-dialog-heading-choices"
							>
								{{ sessionSlot('dialog.heading.choices') }}
							</h3>
						}
						@if (sessionStale(); as stale) {
							<output
								[attr.class]="cx(styles.note)"
								data-testid="consent-dialog-stale"
								>{{ stale }}</output
							>
						}
						@if (sessionCategoriesShown()) {
							<div
								inth-session-category-group
								[surface]="'consent-dialog'"
								[idPrefix]="prefix + '-main'"
								[vendors]="phone() ? 'sheet' : 'accordion'"
								[slot]="'consentDialogCategoryGroup'"
								[vendorTableSlot]="'consentDialogVendorTable'"
								(openVendors)="openVendors($event)"
							></div>
						}
					} @else if (eu()) {
						<div
							inth-category-group
							[idPrefix]="prefix + '-main'"
							[testIdPrefix]="'consent-dialog'"
							[vendors]="phone() ? 'sheet' : 'accordion'"
							[slot]="'consentDialogCategoryGroup'"
							[vendorTableSlot]="'consentDialogVendorTable'"
							(openVendors)="openVendors($event)"
						></div>
					} @else {
						@if (saleAvailable()) {
							<section
								inth-rights-row
								[idPrefix]="prefix + '-main'"
								[testIdPrefix]="'consent-dialog'"
								[uiSource]="'dialog'"
								[slot]="'consentDialogRightsRow'"
								(recorded)="showCue()"
							></section>
						}
						<div
							inth-rights-receipt
							[idPrefix]="prefix + '-main'"
							[slot]="'consentDialogReceipt'"
						></div>
						<button
							type="button"
							[attr.class]="
								part('consentDialogPreferencesRow', styles.navRow).className
							"
							[attr.style]="part('consentDialogPreferencesRow').style"
							[attr.aria-expanded]="phone() ? null : bool(preferencesOpen())"
							[attr.aria-controls]="phone() ? null : prefix + '-preferences'"
							[attr.aria-haspopup]="phone() ? 'dialog' : null"
							data-opener="preferences"
							data-testid="consent-dialog-preferences-row"
							(click)="preferencesClick()"
						>
							<span [attr.class]="cx(styles.navRowLabel)"
								>{{ preferencesCopy().title
								}}<span [attr.class]="cx(styles.navRowMeta)">{{
									preferencesCopy().summary + ' · ' + preferencesCopy().onCount
								}}</span></span
							>
							<span
								[attr.class]="cx(styles.chevron)"
								[attr.data-direction]="phone() ? 'end' : 'down'"
								><svg
									inth-chevron-glyph
									[direction]="phone() ? 'end' : 'down'"
								></svg
							></span>
						</button>
						@if (!phone()) {
							<div
								[attr.class]="cx(styles.disclosure)"
								[attr.id]="prefix + '-preferences'"
								[attr.data-open]="bool(preferencesOpen())"
								[attr.inert]="preferencesOpen() ? null : ''"
								data-testid="consent-dialog-preferences-panel"
							>
								<div [attr.class]="cx(styles.disclosureInner)">
									<div [attr.class]="cx(styles.preferencesPanel)">
										<ng-container
											[ngTemplateOutlet]="usCategories"
											[ngTemplateOutletContext]="{
												$implicit: prefix + '-main',
											}"
										/>
									</div>
								</div>
							</div>
						}
					}
				</section>
				@if (shownSheet(); as sheet) {
					<section
						inth-dialog-layer
						#sheetLayer
						[idPrefix]="prefix + '-sheet'"
						[title]="sheetTitle()"
						[intro]="sheetIntro()"
						[closeLabel]="sheetCloseLabel()"
						[footer]="
							session && vendorCategory() ? sessionSheetFooter : sheetFooter
						"
						[status]="sheetStatus()"
						[nested]="true"
						[top]="true"
						[closing]="sheet.closing"
						[depth]="0"
						[eu]="eu()"
						[sheetId]="sheet.id"
						(closed)="popSheet()"
					>
						@if (session && vendorCategory()) {
							<!-- Contract 2: the same sheet, worded from the pack, over the
							     envelope's rows for that category. -->
							<div
								inth-session-category-group
								[surface]="'consent-dialog'"
								[idPrefix]="prefix + '-sheet'"
								[only]="vendorCategory() ?? undefined"
								[vendors]="'inline'"
								[slot]="'consentDialogCategoryGroup'"
								[vendorTableSlot]="'consentDialogVendorTable'"
							></div>
						} @else if (vendorCategory()) {
							<!-- Angular 20 has no alias on @else if. -->
							<div
								inth-category-group
								[idPrefix]="prefix + '-sheet'"
								[testIdPrefix]="'consent-dialog'"
								[only]="vendorCategory() ?? undefined"
								[vendors]="'inline'"
								[slot]="'consentDialogCategoryGroup'"
								[vendorTableSlot]="'consentDialogVendorTable'"
							></div>
						} @else {
							<ng-container
								[ngTemplateOutlet]="usCategories"
								[ngTemplateOutletContext]="{ $implicit: prefix + '-sheet' }"
							/>
						}
					</section>
				}
			</div>
		}
		<ng-template
			#usCategories
			let-idPrefix
		>
			<div
				inth-category-group
				[idPrefix]="idPrefix"
				[testIdPrefix]="'consent-dialog'"
				[exclude]="usExclude()"
				[apply]="'immediate'"
				[uiSource]="'dialog'"
				[vendors]="'accordion'"
				[slot]="'consentDialogCategoryGroup'"
				[vendorTableSlot]="'consentDialogVendorTable'"
				(applied)="showCue()"
			>
				@if (saleCategory()) {
					<div
						inth-advertising-row
						[on]="saleOn()"
						[idPrefix]="prefix"
						[testId]="'consent-dialog-advertising-row'"
					></div>
				}
			</div>
		</ng-template>
		<ng-template #mainFooter>
			@if (legal(); as legal) {
				<a
					[attr.class]="cx(styles.quietLink)"
					[attr.href]="legal.href"
					[attr.target]="legal.target"
					[attr.rel]="legal.rel ?? null"
					[attr.data-testid]="
						eu()
							? 'consent-dialog-legal-link-cookiePolicy'
							: 'consent-dialog-legal-link-privacyPolicy'
					"
					>{{ legal.label }}</a
				>
			} @else {
				<span></span>
			}
			<div [attr.class]="cx(styles.footerActions)">
				@if (eu()) {
					<button
						inth-choice-button
						[consentAction]="'reject'"
						[variant]="'neutral'"
						[mode]="'stroke'"
						data-testid="consent-dialog-reject-all"
						(click)="commit('refuse')"
					>
						{{ copy().rejectAll }}
					</button>
					<button
						inth-choice-button
						[consentAction]="'accept'"
						[variant]="'neutral'"
						[mode]="'stroke'"
						data-testid="consent-dialog-accept-all"
						(click)="commit('allow')"
					>
						{{ copy().acceptAll }}
					</button>
					<!-- Enabled only once what would run differs from the record (EU-03). -->
					<button
						inth-choice-button
						[consentAction]="'save'"
						[primary]="true"
						[slot]="'consentDialogSaveButton'"
						[disabled]="!hasChanges()"
						data-testid="consent-dialog-save-button"
						(click)="commit('save')"
					>
						{{ copy().save }}
					</button>
				} @else {
					<ng-container
						[ngTemplateOutlet]="doneButton"
						[ngTemplateOutletContext]="{
							cue: shownSheet() ? 0 : cue(),
							testId: 'consent-dialog-done',
							sheet: false,
						}"
					/>
				}
			</div>
		</ng-template>
		<!-- Contract 2: the envelope's settings actions, in its order and groups (§4.2). -->
		<ng-template #sessionFooter>
			@if (legal(); as legal) {
				<a
					[attr.class]="cx(styles.quietLink)"
					[attr.href]="legal.href"
					[attr.target]="legal.target"
					[attr.rel]="legal.rel ?? null"
					data-testid="consent-dialog-legal-link-cookiePolicy"
					>{{ legal.label }}</a
				>
			} @else {
				<span></span>
			}
			<div [attr.class]="cx(styles.footerActions)">
				@for (group of sessionGroups(); track $index) {
					@if (group.equal) {
						<div [attr.class]="equalGroupClass()">
							@for (action of group.actions; track action) {
								<ng-container
									[ngTemplateOutlet]="sessionAction"
									[ngTemplateOutletContext]="{ $implicit: action }"
								/>
							}
						</div>
					} @else {
						@for (action of group.actions; track action) {
							<ng-container
								[ngTemplateOutlet]="sessionAction"
								[ngTemplateOutletContext]="{ $implicit: action }"
							/>
						}
					}
				}
			</div>
		</ng-template>
		<ng-template
			#sessionAction
			let-action
		>
			<!-- Save is primary; the others are neutral, or every action of a
			     equal-weight group takes its lead's look (§4.6). Save is enabled
			     only once the draft changes a choice (EU-03). -->
			<button
				inth-choice-button
				[consentAction]="action"
				[primary]="sessionPrimary(action)"
				[variant]="sessionNeutral(action) ? 'neutral' : undefined"
				[mode]="sessionNeutral(action) ? 'stroke' : undefined"
				[slot]="action === 'save' ? 'consentDialogSaveButton' : undefined"
				[disabled]="action === 'save' && !sessionDirty()"
				[attr.data-inth-control]="sessionControl(action) ?? null"
				[attr.data-testid]="sessionTestId(action)"
				[inthSessionBind]="sessionControl(action)"
				(click)="sessionAct(action)"
			>
				{{ sessionLabel(action) }}
			</button>
		</ng-template>
		<!-- Contract 2: the vendor sheet's footer, worded from the pack. -->
		<ng-template #sessionSheetFooter>
			<span [attr.class]="cx(styles.footerNote)">{{
				vendorSheet()?.note
			}}</span>
			<div [attr.class]="cx(styles.footerActions)">
				<ng-container
					[ngTemplateOutlet]="doneButton"
					[ngTemplateOutletContext]="{
						cue: 0,
						testId: 'consent-dialog-sheet-done',
						sheet: true,
					}"
				/>
			</div>
		</ng-template>
		<ng-template #sheetFooter>
			<span [attr.class]="cx(styles.footerNote)">{{ copy().sheetNote }}</span>
			<div [attr.class]="cx(styles.footerActions)">
				<ng-container
					[ngTemplateOutlet]="doneButton"
					[ngTemplateOutletContext]="{
						cue: eu() ? 0 : cue(),
						testId: 'consent-dialog-sheet-done',
						sheet: true,
					}"
				/>
			</div>
		</ng-template>
		<!-- Done closes and commits nothing (LAW-04). Its label never changes
		(SR-07): the cue sits beside it, and its slot is always there, so Done
		keeps its node and focus (FOC-06, MOT-04). -->
		<ng-template
			#doneButton
			let-cue="cue"
			let-testId="testId"
			let-sheet="sheet"
		>
			<span
				[attr.class]="cx(styles.cueSlot)"
				aria-hidden="true"
			>
				@for (shown of cueKeys(cue); track shown) {
					<span
						[attr.class]="cx(styles.savedCue)"
						data-testid="consent-dialog-saved-cue"
						><svg inth-check-glyph></svg>{{ savedCueLabel() }}</span
					>
				}
			</span>
			<button
				inth-choice-button
				[primary]="true"
				[slot]="'consentDialogDoneButton'"
				[baseClass]="styles.done"
				[attr.data-cue]="cue > 0 ? 'true' : null"
				[attr.data-testid]="testId"
				(click)="sheet ? popSheet() : close()"
			>
				<span
					[attr.class]="cx(styles.doneCheck)"
					aria-hidden="true"
					><svg inth-check-glyph></svg></span
				>{{ doneLabel() }}
			</button>
		</ng-template>`,
})
export class ConsentDialogBody {
	readonly #consent = inject(ConsentManager);
	readonly #theme = inject(ConsentTheme);
	readonly #styles = inject(ConsentStyles);
	readonly #draft = inject(SurfaceDraft);
	/** Contract 2: the session the dialog renders from (§4.2). @internal */
	protected readonly session = inject(ConsentSession, { optional: true });
	readonly #sessionState = computed(() => this.session?.state() ?? null);
	/** Contract 2: the rights rows, one per right the envelope links to. @internal */
	protected readonly sessionRights = computed(() => {
		const state = this.#sessionState();
		return state ? envelopePanel(state, 'dialog').rights : [];
	});
	/** Contract 2: whether the dialog shows the category group. @internal */
	protected readonly sessionCategoriesShown = computed(
		() => sessionCategories(this.#sessionState(), 'consent-dialog').length > 0
	);
	/** Contract 2: the draft changes a control, so Save may record it. @internal */
	protected readonly sessionDirty = computed(
		() => this.#sessionState()?.dirty === true
	);
	/** Contract 2: the note that the settings are out of date, if any. @internal */
	protected readonly sessionStale = computed(
		() => this.#sessionState()?.staleNote ?? null
	);
	/** Contract 2: a group holding an equal-weight action, sized alike (§4.6). @internal */
	protected readonly equalGroupClass = computed(() =>
		[this.cx(styles.footerActions), SESSION_CLASSES.equalWeight]
			.filter(Boolean)
			.join(' ')
	);

	/** Drop the stock classes. Defaults to the provider's `noStyle`. */
	readonly noStyle = input<boolean | undefined>(undefined);
	/** Skip the sheet exit. Defaults to the provider's `disableAnimation`. */
	readonly disableAnimation = input<boolean | undefined>(undefined);
	/**
	 * Control the open state. `true` asks the consent manager to show the
	 * dialog, so the banner leaves and sheets, Escape and the receipt work
	 * as for any open dialog; Close and Escape then close it through the
	 * consent manager and emit `openChange(false)`, and `open` must turn
	 * `false` and back to `true` to ask again. `false` hides it whatever the
	 * consent manager shows, and turning it `false` while the dialog shows
	 * closes it through the consent manager, as Close does. Unset, it follows
	 * `activeUI === 'dialog'`.
	 */
	readonly open = input<boolean | undefined>(undefined);
	/** Emits `false` when a controlled dialog asks to close. */
	readonly openChange = output<boolean>();
	/** The policy models the dialog opens for. */
	readonly models = input<readonly string[] | undefined>(undefined);
	/**
	 * Which legal link the footer may show: the Cookie Policy for the EU,
	 * the Privacy Policy for the US. `undefined` shows it, `null` hides it,
	 * and a list shows it only when its key is in the list.
	 */
	readonly legalLinks = input<ConsentDialogLegalLinks | undefined>(undefined);

	/** @internal */
	protected readonly styles = styles;
	/** @internal */
	protected readonly bool = bool;
	/** @internal */
	protected readonly prefix = uniqueId('inth-pcd');

	readonly #noStyle = resolveNoStyle(this.noStyle);
	readonly #surface = injectSurfaceSession();
	/** @internal */
	protected readonly phone = injectPhoneLayout();
	readonly #reducedMotion = computed(
		() => this.disableAnimation() ?? this.#theme.disableAnimation()
	);
	/**
	 * `disableAnimation`, from the input or the provider: the root carries
	 * `data-animation="off"`, and a closing sheet leaves at once.
	 *
	 * @internal
	 */
	protected readonly animationOff = computed(() => this.#reducedMotion());

	private readonly backdrop = viewChild<ElementRef<HTMLElement>>('backdrop');
	private readonly mainLayer = viewChild('main', { read: DialogLayer });
	private readonly sheetLayer = viewChild('sheetLayer', {
		read: DialogLayer,
	});

	/**
	 * The model and the US markers decide the body, never the prompt: an EU
	 * opt-in policy that shows no banner still gets the EU dialog.
	 *
	 * @internal
	 */
	protected readonly eu = computed(() => {
		// Contract 2: settings that save staged choices read as the EU's, as
		// React's do; the session resolves no contract-1 rule.
		const state = this.#sessionState();
		if (state) {
			return state.settings?.orderedActions.includes('save') === true;
		}
		return (
			resolvePrivacyChoicesRegime(this.#consent.snapshot().policyRule) === 'eu'
		);
	});
	readonly #modelAllowed = computed(() => {
		const models = this.models();
		return !models || models.includes(this.#consent.model());
	});
	/** @internal */
	protected readonly isOpen = computed(
		() =>
			this.open() !== false &&
			this.#consent.activeUI() === 'dialog' &&
			// Contract 2: whenever the envelope has settings (§4.2).
			(this.session
				? (this.#sessionState()?.settings ?? null) !== null
				: this.#consent.hasConsentUi() && this.#modelAllowed())
	);
	/** Contract 2: the surface's language, when the session sets one. @internal */
	protected readonly sessionLanguage = computed(
		() => this.#sessionState()?.text.language ?? null
	);
	/** Contract 2: the surface's direction (§5.4). @internal */
	protected readonly sessionDir = computed(
		() => this.#sessionState()?.text.dir ?? null
	);
	/**
	 * Contract 2: with rights and switch rows both, each section takes the
	 * pack's heading.
	 *
	 * @internal
	 */
	protected readonly sessionSections = computed(() => {
		const state = this.#sessionState();
		return (
			state !== null &&
			state.rightEntries.length > 0 &&
			state.rowViews.length > 0
		);
	});
	/** The dialog's title: the pack's (`dialog.title`) under contract 2. @internal */
	protected readonly title = computed(
		() => this.#sessionState()?.slots['dialog.title'] ?? this.copy().title
	);
	/** The close button's name: the pack's (`dialog.close`) under contract 2. @internal */
	protected readonly closeLabel = computed(
		() => this.#sessionState()?.slots['dialog.close'] ?? this.copy().close
	);
	/** Done: the pack's (`dialog.done`) under contract 2. @internal */
	protected readonly doneLabel = computed(
		() => this.#sessionState()?.slots['dialog.done'] ?? this.copy().done
	);
	/** The saved cue: the pack's (`dialog.saved-cue`) under contract 2. @internal */
	protected readonly savedCueLabel = computed(
		() =>
			this.#sessionState()?.slots['dialog.saved-cue'] ?? this.copy().savedCue
	);
	/** Contract 2: the settings footer's groups, each marked when it holds an equal-weight action. @internal */
	protected readonly sessionGroups = computed(() => {
		const settings = this.#sessionState()?.settings;
		if (!settings) {
			return [];
		}
		return settings.actionGroups
			.map((group) => group.filter((action) => SESSION_ACTIONS.has(action)))
			.filter((actions) => actions.length > 0)
			.map((actions) => ({
				actions,
				equal:
					actions.length > 1 &&
					actions.some((action) => settings.equal.includes(action)),
			}));
	});
	/** @internal */
	protected readonly textDirection = computed(() =>
		getTextDirection(this.#consent.translations()?.language)
	);
	/**
	 * Phone sheets take the prompt's resolved phone edge style, which the
	 * policy and a Card's own rule (always inset) have already settled.
	 *
	 * @internal
	 */
	protected readonly edgeStyle = computed(
		() =>
			// Contract 2: the envelope's layout, from the project config.
			(this.#sessionState()
				? this.#sessionState()?.layout?.phone.edgeStyle
				: resolveConsentPresentation({
						policy: this.#consent.snapshot().policyRule,
						presentation: this.#consent.presentation(),
						surface: 'prompt',
					}).container?.phone.edgeStyle) ?? 'inset'
	);
	/** @internal */
	protected readonly copy = computed(() =>
		resolvePrivacyChoicesDialogCopy(this.#consent.copy(), { eu: this.eu() })
	);
	readonly #sale = computed(() => resolveSaleRight(this.#consent.snapshot()));
	/** @internal */
	protected readonly saleAvailable = computed(() =>
		hasSaleRight(this.#consent.snapshot())
	);
	/** @internal */
	protected readonly saleCategory = computed(() => this.#sale().category);
	/** @internal */
	protected readonly saleOn = computed(() => this.#sale().selected === 'allow');
	/** @internal */
	protected readonly usExclude = computed((): readonly AllConsentNames[] => {
		const category = this.saleCategory();
		return category ? [category] : [];
	});
	/** The GPC note replaces the intro, never both (LAY-04). @internal */
	protected readonly intro = computed(() => {
		const sale = this.#sale();
		const gpcLocked = sale.available && sale.lock === 'gpc-active';
		const state = this.#sessionState();
		if (state) {
			// Contract 2: the pack's (`dialog.intro`). A locked right's note
			// replaces it, as the GPC note does.
			const rightLocked = state.rightEntries.some(
				({ control }) =>
					control.disabled === true && state.text.noteOf(control) !== null
			);
			return !this.eu() && rightLocked ? null : state.slots['dialog.intro'];
		}
		return !this.eu() && gpcLocked ? null : this.copy().intro;
	});
	/** @internal */
	protected readonly hasChanges = computed(
		() => this.#draft.state().hasEffectiveChanges
	);
	/** @internal */
	protected readonly preferencesOpen = linkedSignal(() => {
		// A closed dialog starts over: Preferences folded.
		this.isOpen();
		return false;
	});
	/** @internal */
	protected readonly preferencesCopy = computed(() => {
		const { displayedCategories, values } = this.#draft.state();
		const sale = this.saleCategory();
		const count = displayedCategories.filter(
			(name) => name !== 'necessary' && name !== sale && values[name]
		).length;
		return resolvePreferencesRowCopy(this.#consent.copy(), count);
	});
	/** @internal */
	protected readonly legal = computed(() => {
		const key = this.eu() ? 'cookiePolicy' : 'privacyPolicy';
		const allowed = this.legalLinks();
		const state = this.#sessionState();
		// Contract 2: the link's label is the pack's (`link.*`).
		const [legal] = legalLinkEntries(
			this.#consent.legalLinks(),
			allowed === undefined
				? [key]
				: (allowed?.filter((entry) => entry === key) ?? []),
			this.#consent.copy().legalLinks,
			state ? packLegalLabels(state) : undefined,
			// Contract 2: the session's URLs (`/init`), else the host's.
			state ? this.session?.session.view?.legalLinks : undefined
		);
		return legal ?? null;
	});
	/** @internal */
	// The root is the backdrop and the dialog's surface: it takes the
	// `consentDialog` slot and `consentDialogOverlay`, which styled the
	// backdrop element of earlier releases, as React does.
	protected readonly rootPart = computed(() =>
		slotPart(
			'consentDialog',
			foldSlots(this.#theme.theme(), ['consentDialogOverlay', 'consentDialog']),
			this.#noStyle(),
			styles.backdrop
		)
	);

	/** The sheet on top, kept for its exit while it animates out (NEST-03). */
	readonly #topSheet = computed(() => {
		const { sheets } = this.#surface.state();
		return sheets[sheets.length - 1] ?? null;
	});
	/**
	 * Nothing is left to animate under reduced motion, on desktop or in a
	 * closed dialog, so a sheet leaves at once there (NEST-06).
	 */
	readonly #exitsAtOnce = computed(
		() => this.#reducedMotion() || !this.phone() || !this.isOpen()
	);
	/** @internal */
	protected readonly shownSheet = linkedSignal<
		{ id: string | null; atOnce: boolean },
		ShownSheet | null
	>({
		computation: ({ atOnce, id }, previous) => {
			const shown = previous?.value ?? null;
			if (id !== null) {
				// A sheet reopened while it animates out shows again at once,
				// and its exit timer goes with the closing state (NEST-03).
				return shown?.id === id && !shown.closing
					? shown
					: { closing: false, id };
			}
			if (shown && (atOnce || !shown.closing)) {
				return atOnce ? null : { ...shown, closing: true };
			}
			return shown;
		},
		equal: (a, b) => a?.id === b?.id && a?.closing === b?.closing,
		source: () => ({
			atOnce: this.#exitsAtOnce(),
			id: this.#topSheet()?.id ?? null,
		}),
	});
	/** @internal */
	protected readonly sheetOpen = computed(() => {
		const sheet = this.shownSheet();
		return Boolean(sheet && !sheet.closing);
	});
	/** @internal */
	protected readonly vendorCategory = computed(() => {
		const id = this.shownSheet()?.id;
		return id?.startsWith(VENDOR_SHEET_PREFIX)
			? (id.slice(VENDOR_SHEET_PREFIX.length) as AllConsentNames)
			: null;
	});
	readonly #vendorCopy = computed(() => {
		const category = this.vendorCategory();
		return category && !this.session
			? resolveVendorTableCopy(this.#consent.copy(), {
					category: resolveCategoryTitle(this.#consent.copy(), category),
					count: 0,
					onCount: 0,
					open: true,
				})
			: null;
	});
	/** Contract 2: the vendor sheet's words, from the pack (`panelVendorSheet`). @internal */
	protected readonly vendorSheet = computed(() => {
		const state = this.#sessionState();
		const category = this.vendorCategory();
		return state && category ? panelVendorSheet(state, category) : null;
	});
	/** @internal */
	protected readonly sheetTitle = computed(
		() =>
			this.vendorSheet()?.title ??
			this.#vendorCopy()?.table ??
			this.copy().preferencesTitle
	);
	/** @internal */
	protected readonly sheetIntro = computed(() => {
		const sheet = this.vendorSheet();
		if (sheet) {
			return sheet.intro;
		}
		return this.vendorCategory()
			? this.copy().vendorSheetIntro
			: this.copy().preferencesIntro;
	});
	/** @internal */
	protected readonly sheetCloseLabel = computed(
		() =>
			this.vendorSheet()?.close ??
			this.#vendorCopy()?.close ??
			this.copy().preferencesClose
	);
	/** @internal */
	protected readonly sheetStatus = computed(() => {
		const { announcement } = this.#surface.state();
		const sheet = this.shownSheet();
		return sheet && announcement && announcement.layer === sheet.id
			? announcementText(announcement)
			: '';
	});
	/** @internal */
	protected readonly mainStatus = computed(() => {
		const state = this.#surface.state();
		return state.announcement?.layer === MAIN_LAYER && state.sheets.length === 0
			? announcementText(state.announcement)
			: '';
	});

	/** The "Saved" cue beside Done, replayed on every change (SR-07, MOT-03). @internal */
	protected readonly cue = signal(0);
	#cueCount = 0;

	constructor() {
		effect(() => {
			this.#styles.ensure(
				DIALOG_SHEETS,
				this.#noStyle(),
				SURFACE_SCOPES.dialog
			);
		});
		// Keep the draft in step with the dialog: unsaved EU edits are dropped
		// whenever it closes (EU-02).
		effect((onCleanup) => {
			const session = this.#surface.session();
			const draft = this.#draft.draft();
			onCleanup(session.attachDraft(draft));
		});
		// The cue goes after a moment, on a timer.
		effect((onCleanup) => {
			if (this.cue() === 0) {
				return;
			}
			const timer = setTimeout(() => this.cue.set(0), CUE_MS);
			onCleanup(() => clearTimeout(timer));
		});
		// A closing sheet animates out, then unmounts. The timer clears only
		// the exit it was set for, never a sheet shown since.
		effect((onCleanup) => {
			const exiting = this.shownSheet();
			if (!exiting?.closing) {
				return;
			}
			const timer = setTimeout(
				() =>
					this.shownSheet.update((current) =>
						current === exiting ? null : current
					),
				SHEET_EXIT_MS
			);
			onCleanup(() => clearTimeout(timer));
		});
		this.#followOpenRequest();
		this.#followControlledClose();
		// Desktop never nests, and a viewport change drops open sheets
		// (NEST-01, NEST-06).
		effect(() => {
			if (!this.phone() && this.#surface.state().sheets.length > 0) {
				untracked(() => this.#surface.session().popSheet());
			}
		});
		this.#followOpen();
		this.#followSheet();
		this.#followEscape();
		this.#followBackdrop();
		this.#followScroll();
	}

	/**
	 * A controlled `open` goes through the consent manager, so the session,
	 * sheets and Escape follow this dialog and the banner hands over to it.
	 * It asks once each time it turns true; Close and Escape then close the
	 * dialog as usual.
	 */
	#followOpenRequest(): void {
		let requested = false;
		effect(() => {
			if (this.open() !== true) {
				requested = false;
				return;
			}
			if (requested || !this.#consent.hasConsentUi() || !this.#modelAllowed()) {
				return;
			}
			requested = true;
			this.#claimed = true;
			untracked(() => {
				const kernel = this.#consent.kernel();
				if (kernel.getSnapshot().activeUI !== 'dialog') {
					showConsentSurface(kernel, 'dialog');
				}
			});
		});
	}

	/**
	 * Whether the consent manager's dialog is this one's: asked for by a
	 * controlled `open`, or shown. It is held from the request, not from the
	 * first render, so `open` turning false before the dialog shows closes
	 * it too, and the banner comes back.
	 */
	#claimed = false;

	/**
	 * A controlled `open` turning false closes the dialog it asked for or
	 * showed through the consent manager, as Close does, so an unanswered
	 * banner comes back and no sheet stays pushed under a hidden dialog. A
	 * dialog the consent manager opened while `open` was already false
	 * stays its own.
	 */
	#followControlledClose(): void {
		effect(() => {
			if (this.isOpen()) {
				this.#claimed = true;
			}
			if (this.#consent.activeUI() !== 'dialog') {
				this.#claimed = false;
				return;
			}
			if (this.open() !== false || !this.#claimed) {
				return;
			}
			this.#claimed = false;
			untracked(() => {
				const kernel = this.#consent.kernel();
				if (kernel.getSnapshot().activeUI !== 'dialog') {
					return;
				}
				showConsentSurface(kernel, 'none');
				if (kernel.getSnapshot().activeUI === 'banner') {
					focusReturningBanner();
				}
			});
		});
	}

	/**
	 * Open: the page is inert, focus moves to the title and is trapped in
	 * the top layer, and returns to the opener on close (FOC-01..03).
	 */
	#followOpen(): void {
		afterRenderEffect((onCleanup) => {
			const backdrop = this.backdrop()?.nativeElement;
			const main = this.mainLayer();
			if (!(this.isOpen() && backdrop && main)) {
				return;
			}
			untracked(() => {
				// The focused control itself, not the host of the shadow root it is
				// in, so focus can go back to a button inside a web component.
				let opener: Element | null = deepActiveElement(document);
				const kernel = this.#consent.kernel();
				const release = attachPageBlock(backdrop);
				// Back from an opt-out (after its revocation reload, or from a
				// one-click opt-out link), the dialog opens on the receipt that
				// confirms it.
				const receipt = takeReceiptFocus(kernel)
					? main
							.element()
							.querySelector<HTMLElement>(
								'[data-testid="consent-dialog-receipt"][data-open="true"]'
							)
					: null;
				const untrap = attachTopLayerTrap(main.element(), {
					initialFocus: receipt ?? main.heading(),
					returnFocus: () => {
						const target = opener;
						opener = null;
						// Closing without a decision brings the banner back; focus
						// moves to it once it renders (BNR-05, FOC-03).
						if (kernel.getSnapshot().activeUI === 'banner') {
							focusReturningBanner();
						}
						// The page is released by now, so an opener that cannot take
						// focus is skipped: one that unmounted while the dialog was
						// open, such as the floating trigger, or one the page hides.
						return restoreFocus({
							fallbacks: RETURN_TARGETS,
							opener: target,
							root: main.element(),
						});
					},
				});
				onCleanup(() => {
					// Release the page first: focus can't return to an inert opener.
					release();
					untrap();
				});
			});
		});
	}

	/**
	 * A sheet is the top layer while it shows: it holds focus, and closing
	 * it returns focus to the row that opened it (NEST-04).
	 */
	#followSheet(): void {
		afterRenderEffect((onCleanup) => {
			const sheet = this.sheetLayer();
			if (!(this.isOpen() && this.sheetOpen() && sheet)) {
				return;
			}
			untracked(() => {
				const { sheets } = this.#surface.session().getState();
				const openerKey = sheets[sheets.length - 1]?.opener ?? '';
				const main = this.mainLayer();
				onCleanup(
					attachTopLayerTrap(sheet.element(), {
						initialFocus: sheet.heading(),
						returnFocus: () =>
							main
								?.element()
								.querySelector<HTMLElement>(`[data-opener="${openerKey}"]`) ??
							main?.heading() ??
							null,
					})
				);
			});
		});
	}

	/** Escape: the top sheet, then an open confirmation, then the dialog (FOC-04). */
	#followEscape(): void {
		effect((onCleanup) => {
			if (!this.isOpen()) {
				return;
			}
			const session = this.#surface.session();
			const onKeyDown = (event: KeyboardEvent) => {
				if (event.key !== 'Escape' || event.defaultPrevented) {
					return;
				}
				// Contract 2: with no sheet on top, the rights row's open
				// confirmation closes first, as contract 1's does (FOC-04). The
				// lift stays unconfirmed.
				if (
					this.session &&
					untracked(this.#sessionState)?.confirm &&
					session.getState().sheets.length === 0
				) {
					this.session.cancelLift();
					event.preventDefault();
					return;
				}
				const outcome = session.escape({ blocking: true, focusInside: true });
				if (outcome !== 'ignore') {
					event.preventDefault();
				}
				if (outcome === 'close-dialog' && this.open() !== undefined) {
					this.openChange.emit(false);
				}
			};
			document.addEventListener('keydown', onKeyDown);
			onCleanup(() => document.removeEventListener('keydown', onKeyDown));
		});
	}

	/**
	 * A tap on the dimmed parent closes only the sheet, and the tap's click
	 * never lands on what is under it (NEST-04, NEST-05).
	 */
	#followBackdrop(): void {
		afterRenderEffect((onCleanup) => {
			const backdrop = this.backdrop()?.nativeElement;
			if (!(this.isOpen() && backdrop)) {
				return;
			}
			untracked(() => {
				const session = this.#surface.session();
				onCleanup(
					attachBackdropGuard(backdrop, {
						isBackdrop: (target) =>
							session.getState().sheets.length > 0 &&
							!(this.sheetLayer()?.element().contains(target) ?? false),
						onBackdrop: () => {
							session.popSheet();
						},
					})
				);
			});
		});
	}

	/** Scroll-edge fades on each body (LAY-08), and the Preferences reveal (LAY-05). */
	#followScroll(): void {
		afterRenderEffect((onCleanup) => {
			const main = this.mainLayer();
			if (!(this.isOpen() && main)) {
				return;
			}
			const fades = attachScrollFades(main.body());
			onCleanup(() => fades());
		});
		afterRenderEffect((onCleanup) => {
			const sheet = this.sheetLayer();
			if (!(this.isOpen() && this.shownSheet() && sheet)) {
				return;
			}
			const fades = attachScrollFades(sheet.body());
			onCleanup(() => fades());
		});
		afterRenderEffect((onCleanup) => {
			const main = this.mainLayer();
			if (!(this.isOpen() && this.preferencesOpen() && main)) {
				return;
			}
			untracked(() => {
				const session = this.#surface.session();
				const { token } = session.getState();
				onCleanup(
					scheduleReveal(
						() => {
							const body = main.body();
							const trigger = body.querySelector<HTMLElement>(
								'[data-testid="consent-dialog-preferences-row"]'
							);
							const panel = body.querySelector<HTMLElement>(
								'[data-testid="consent-dialog-preferences-panel"]'
							);
							if (trigger && panel) {
								revealDisclosure(trigger, panel, { body });
							}
						},
						{ isCurrent: () => session.isCurrent(token) }
					)
				);
			});
		});
	}

	/** @internal */
	protected cx(...names: (string | undefined)[]): string | null {
		return cx(this.#noStyle(), ...names);
	}

	/** @internal */
	protected part(
		key: Parameters<typeof slotPart>[0],
		...base: (string | undefined)[]
	) {
		return slotPart(key, this.#theme.theme(), this.#noStyle(), ...base);
	}

	/** One key while the cue shows, a new one per change, so it replays. @internal */
	protected cueKeys(cue: number): readonly number[] {
		return cue > 0 ? [cue] : [];
	}

	/** @internal */
	protected showCue(): void {
		this.#cueCount += 1;
		this.cue.set(this.#cueCount);
	}

	/** Contract 2: the settings control an action presses; Save is the draft's. @internal */
	protected sessionControl(action: SurfaceAction): string | undefined {
		const id = this.#sessionState()?.settings?.controls[action];
		return id === SAVE_CONTROL ? undefined : id;
	}

	/** Contract 2: an action's text, the pack's label for the control it presses. @internal */
	protected sessionLabel(action: SurfaceAction): string {
		const id = this.sessionControl(action);
		const shown =
			id === undefined ? undefined : this.session?.text(`control.${id}`);
		return shown?.text ?? this.#sessionState()?.labels[action] ?? '';
	}

	/** Contract 2: a named slot's pack text. @internal */
	protected sessionSlot(slot: SurfaceSlot): string {
		return this.#sessionState()?.slots[slot] ?? '';
	}

	/**
	 * Save is the primary action; every action of a `weight: 'equal'`
	 * group takes the lead's look (§4.6).
	 *
	 * @internal
	 */
	protected sessionPrimary(action: SurfaceAction): boolean {
		const settings = this.#sessionState()?.settings;
		const [lead] = settings?.equal ?? [];
		if (settings && lead !== undefined && settings.equal.includes(action)) {
			return settings.primaryActions.includes(lead);
		}
		return action === 'save';
	}

	/** Reject and Accept read neutral unless an equal-weight group decides their look. @internal */
	protected sessionNeutral(action: SurfaceAction): boolean {
		const equal = this.#sessionState()?.settings?.equal ?? [];
		return action !== 'save' && !equal.includes(action);
	}

	/** The stock dialog's test ids for its actions. @internal */
	protected sessionTestId(action: SurfaceAction): string {
		if (action === 'reject') {
			return 'consent-dialog-reject-all';
		}
		if (action === 'accept') {
			return 'consent-dialog-accept-all';
		}
		return action === 'save'
			? 'consent-dialog-save-button'
			: `consent-dialog-${action}-button`;
	}

	/** Contract 2: the action through the settings set of the view last rendered. @internal */
	protected sessionAct(action: SurfaceAction): void {
		this.session?.act(action, 'settings');
		if (this.open() !== undefined) {
			this.openChange.emit(false);
		}
	}

	/** @internal */
	protected close(): void {
		if (this.session) {
			// Escape, the close button or the backdrop: nothing is recorded (§3.4).
			this.session.closeSettings();
			if (this.open() !== undefined) {
				this.openChange.emit(false);
			}
			return;
		}
		showConsentSurface(this.#consent.kernel(), 'none');
		if (this.open() !== undefined) {
			this.openChange.emit(false);
		}
	}

	/** @internal */
	protected popSheet(): void {
		this.#surface.session().popSheet();
	}

	/** @internal */
	protected preferencesClick(): void {
		if (this.phone()) {
			this.#surface.session().pushSheet(PREFERENCES_SHEET, PREFERENCES_OPENER);
		} else {
			this.preferencesOpen.update((open) => !open);
		}
	}

	/** @internal */
	protected openVendors(request: OpenVendorsRequest): void {
		this.#surface
			.session()
			.pushSheet(`${VENDOR_SHEET_PREFIX}${request.category}`, request.opener);
	}

	/** @internal */
	protected commit(action: BannerCommitAction): void {
		commitDialogChoice(this.#consent.kernel(), action, {
			draft: this.#draft.draft(),
			uiSource: 'dialog',
		});
		if (this.open() !== undefined) {
			this.openChange.emit(false);
		}
	}
}
