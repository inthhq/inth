/**
 * The consent dialog ("Your Privacy Choices"): rendered from the policies
 * session's envelope. Loaded lazily by `<inth-consent-dialog>`.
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
	DestroyRef,
	effect,
	inject,
	input,
	linkedSignal,
	output,
	signal,
	untracked,
	viewChild,
} from '@angular/core';
import { MAIN_LAYER } from '@inth/sdk/engine';
import type { AllConsentNames, LegalLinks } from '@inth/sdk/engine';
import { showConsentSurface } from '@inth/sdk/surface-actions';
import { announcementText } from '@inth/sdk/surface-state';
import {
	attachBackdropGuard,
	attachPageBlock,
	attachScrollFades,
	attachTopLayerTrap,
	deepActiveElement,
	restoreFocus,
} from '@inth/sdk/ui/primitives/surface';
import styles from '@inth/sdk/ui/styles/components/consent-dialog';
import { legalLinkNewTabCue } from '@inth/sdk/ui/utils';
import {
	envelopePanel,
	panelVendorSheet,
} from '@inth/sdk/ui/utils/envelope-primitives';
import { SESSION_CLASSES } from '@inth/sdk/ui/utils/envelope-styles';
import type { SurfaceAction } from '@inth/sdk/ui/utils/envelope-surface';
import { SAVE_CONTROL } from '@inth/sdk/ui/utils/envelope-surface';
import type { SurfaceSlot } from '@inth/sdk/ui/utils/surface-slots';

import { ConsentManager } from '../core/consent-manager';
import { ConsentStyles, SURFACE_SCOPES } from '../core/consent-styles';
import { ConsentTheme } from '../core/consent-theme';
import { NoStyleScope, resolveNoStyle } from '../core/no-style-scope';
import { uniqueId } from '../core/unique-id';
import type { OpenVendorsRequest } from '../parts/category-group';
import { CheckIcon } from '../parts/check-icon';
import { ChoiceButton } from '../parts/choice-button';
import {
	injectPhoneLayout,
	injectSurfaceSession,
} from '../parts/inject-surface-session';
import { cx, foldSlots, slotPart } from '../parts/part-class-names.model';
import {
	sessionCategories,
	SessionCategoryGroup,
	SessionRightsRow,
	SessionView,
} from '../parts/session-choices';
import { ConsentSession } from '../shared/consent-session';
import {
	legalLinkEntries,
	packLegalLabels,
} from '../shared/inline-legal-links';
import { SessionBinding } from '../shared/session-binding';
import { DialogLayer } from './dialog-layer';
import { DIALOG_SHEETS } from './dialog-sheets';

type ConsentDialogLegalLinks = readonly (keyof LegalLinks)[] | null;

const CUE_MS = 1700;
const SHEET_EXIT_MS = 160;
const VENDOR_SHEET_PREFIX = 'vendors:';

const SESSION_ACTIONS: ReadonlySet<SurfaceAction> = new Set([
	'accept',
	'reject',
	'save',
]);

const RETURN_TARGETS = [
	'[data-testid="privacy-choices-link"]',
	'[data-testid="consent-dialog-trigger"]',
];

const BANNER_RETURN_FRAMES = 60;

const focusReturningBanner = function focusReturningBanner(): () => void {
	let frame = 0;
	let frames = 0;
	const attempt = () => {
		frame = 0;
		const card = document.querySelector<HTMLElement>(
			'[data-testid="consent-banner-card"]'
		);
		if (card) {
			card.focus({ preventScroll: true });
			return;
		}
		frames += 1;
		if (frames < BANNER_RETURN_FRAMES) {
			frame = requestAnimationFrame(attempt);
		}
	};
	frame = requestAnimationFrame(attempt);
	return () => {
		if (frame !== 0) {
			cancelAnimationFrame(frame);
			frame = 0;
		}
	};
};

interface ShownSheet {
	readonly id: string;
	readonly closing: boolean;
}

/**
 * The consent dialog's body, rendered from the policies session's envelope.
 * Loaded lazily by `<inth-consent-dialog>` when it opens.
 *
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { style: 'display: contents' },
	imports: [
		CheckIcon,
		ChoiceButton,
		NgTemplateOutlet,
		DialogLayer,
		SessionBinding,
		SessionCategoryGroup,
		SessionRightsRow,
	],
	providers: [NoStyleScope, SessionView],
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
				[attr.dir]="sessionDir()"
				[attr.lang]="sessionLanguage()"
				[inthSessionBind]="'surface'"
			>
				<section
					inth-dialog-layer
					#main
					[idPrefix]="prefix + '-main'"
					[title]="title()"
					[intro]="intro()"
					[closeLabel]="closeLabel()"
					[footer]="eu() ? sessionFooter : doneFooter"
					[status]="mainStatus()"
					[nested]="false"
					[top]="!sheetOpen()"
					[depth]="sheetOpen() ? 1 : 0"
					[eu]="eu()"
					(closed)="close()"
				>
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
				</section>
				@if (shownSheet(); as sheet) {
					<section
						inth-dialog-layer
						#sheetLayer
						[idPrefix]="prefix + '-sheet'"
						[title]="sheetTitle()"
						[intro]="sheetIntro()"
						[closeLabel]="sheetCloseLabel()"
						[footer]="sessionSheetFooter"
						[status]="sheetStatus()"
						[nested]="true"
						[top]="true"
						[closing]="sheet.closing"
						[depth]="0"
						[eu]="eu()"
						[sheetId]="sheet.id"
						(closed)="popSheet()"
					>
						@if (vendorCategory()) {
							<div
								inth-session-category-group
								[surface]="'consent-dialog'"
								[idPrefix]="prefix + '-sheet'"
								[only]="vendorCategory() ?? undefined"
								[vendors]="'inline'"
								[slot]="'consentDialogCategoryGroup'"
								[vendorTableSlot]="'consentDialogVendorTable'"
							></div>
						}
					</section>
				}
			</div>
		}
		<ng-template #doneFooter>
			@if (legal(); as legal) {
				<a
					[attr.class]="cx(styles.quietLink)"
					[attr.href]="legal.href"
					[attr.target]="legal.target"
					[attr.rel]="legal.rel ?? null"
					data-testid="consent-dialog-legal-link-privacyPolicy"
					><ng-container>{{ legal.label }}</ng-container>
					@if (legal.opensInNewTab) {
						<span [attr.class]="styles.visuallyHidden">{{
							newTabCue(legal, translations().common.opensInNewTab)
						}}</span>
					}
				</a>
			} @else {
				<span></span>
			}
			<div [attr.class]="cx(styles.footerActions)">
				<ng-container
					[ngTemplateOutlet]="doneButton"
					[ngTemplateOutletContext]="{
						cue: shownSheet() ? 0 : cue(),
						testId: 'consent-dialog-done',
						sheet: false,
					}"
				/>
			</div>
		</ng-template>
		<ng-template #sessionFooter>
			@if (legal(); as legal) {
				<a
					[attr.class]="cx(styles.quietLink)"
					[attr.href]="legal.href"
					[attr.target]="legal.target"
					[attr.rel]="legal.rel ?? null"
					data-testid="consent-dialog-legal-link-cookiePolicy"
					><ng-container>{{ legal.label }}</ng-container>
					@if (legal.opensInNewTab) {
						<span [attr.class]="styles.visuallyHidden">{{
							newTabCue(legal, translations().common.opensInNewTab)
						}}</span>
					}
				</a>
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
			<button
				inth-choice-button
				[consentAction]="action"
				[primary]="sessionPrimary(action)"
				[variant]="sessionNeutral(action) ? 'neutral' : undefined"
				[mode]="sessionNeutral(action) ? 'stroke' : undefined"
				[slot]="action === 'save' ? 'consentDialogSaveButton' : undefined"
				[disabled]="action === 'save' && !sessionCanSave()"
				[attr.data-inth-control]="sessionControl(action) ?? null"
				[attr.data-testid]="sessionTestId(action)"
				[inthSessionBind]="sessionControl(action)"
				(click)="sessionAct(action)"
			>
				{{ sessionLabel(action) }}
			</button>
		</ng-template>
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
	/** @internal */
	protected readonly session = inject(ConsentSession);
	readonly #sessionState = computed(() => this.session.state());
	/** @internal */
	protected readonly sessionRights = computed(
		() => envelopePanel(this.#sessionState(), 'dialog').rights
	);
	/** @internal */
	protected readonly sessionCategoriesShown = computed(
		() => sessionCategories(this.#sessionState(), 'consent-dialog').length > 0
	);
	/** @internal */
	protected readonly sessionCanSave = computed(
		() => this.#sessionState().canSave === true
	);
	/** @internal */
	protected readonly sessionStale = computed(
		() => this.#sessionState().staleNote ?? null
	);
	/** @internal */
	protected readonly equalGroupClass = computed(() =>
		[this.cx(styles.footerActions), SESSION_CLASSES.equalWeight]
			.filter(Boolean)
			.join(' ')
	);

	readonly noStyle = input<boolean | undefined>(undefined);
	readonly disableAnimation = input<boolean | undefined>(undefined);
	readonly open = input<boolean | undefined>(undefined);
	readonly openChange = output<boolean>();
	readonly legalLinks = input<ConsentDialogLegalLinks | undefined>(undefined);

	/** @internal */
	protected readonly styles = styles;
	/** @internal */
	protected readonly newTabCue = legalLinkNewTabCue;
	/** @internal */
	protected readonly translations = this.#consent.copy;
	/** @internal */
	protected readonly prefix = uniqueId('inth-dialog');

	readonly #noStyle = resolveNoStyle(this.noStyle);
	readonly #surface = injectSurfaceSession();
	/** @internal */
	protected readonly phone = injectPhoneLayout();
	readonly #reducedMotion = computed(
		() => this.disableAnimation() ?? this.#theme.disableAnimation()
	);
	/** @internal */
	protected readonly animationOff = computed(() => this.#reducedMotion());

	private readonly backdrop = viewChild<ElementRef<HTMLElement>>('backdrop');
	private readonly mainLayer = viewChild('main', { read: DialogLayer });
	private readonly sheetLayer = viewChild('sheetLayer', {
		read: DialogLayer,
	});

	/** @internal */
	protected readonly eu = computed(
		() =>
			this.#sessionState().settings?.orderedActions.includes('save') === true
	);
	/** @internal */
	protected readonly isOpen = computed(
		() =>
			this.open() !== false &&
			!this.#consent.isIABActive() &&
			this.#consent.activeUI() === 'dialog' &&
			this.#sessionState().settings !== null
	);
	/** @internal */
	protected readonly sessionLanguage = computed(
		() => this.#sessionState().text.language ?? null
	);
	/** @internal */
	protected readonly sessionDir = computed(
		() => this.#sessionState().text.dir ?? null
	);
	/** @internal */
	protected readonly sessionSections = computed(() => {
		const state = this.#sessionState();
		return state.rightEntries.length > 0 && state.rowViews.length > 0;
	});
	/** @internal */
	protected readonly title = computed(
		() => this.#sessionState().slots['dialog.title'] ?? ''
	);
	/** @internal */
	protected readonly closeLabel = computed(
		() => this.#sessionState().slots['dialog.close'] ?? ''
	);
	/** @internal */
	protected readonly doneLabel = computed(
		() => this.#sessionState().slots['dialog.done'] ?? ''
	);
	/** @internal */
	protected readonly savedCueLabel = computed(
		() => this.#sessionState().slots['dialog.saved-cue'] ?? ''
	);
	/** @internal */
	protected readonly sessionGroups = computed(() => {
		const { settings } = this.#sessionState();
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
	protected readonly edgeStyle = computed(
		() => this.#sessionState().layout?.phone.edgeStyle ?? 'inset'
	);
	/** @internal */
	protected readonly intro = computed(() => {
		const state = this.#sessionState();
		const rightLocked = state.rightEntries.some(
			({ control }) =>
				control.disabled === true && state.text.noteOf(control) !== null
		);
		return !this.eu() && rightLocked ? null : state.slots['dialog.intro'];
	});
	/** @internal */
	protected readonly legal = computed(() => {
		const key = this.eu() ? 'cookiePolicy' : 'privacyPolicy';
		const allowed = this.legalLinks();
		const state = this.#sessionState();
		const [legal] = legalLinkEntries(
			this.#consent.legalLinks(),
			allowed === undefined
				? [key]
				: (allowed?.filter((entry) => entry === key) ?? []),
			this.#consent.copy().legalLinks,
			packLegalLabels(state),
			this.session.session.view?.legalLinks
		);
		return legal ?? null;
	});
	/** @internal */
	protected readonly rootPart = computed(() =>
		slotPart(
			'consentDialog',
			foldSlots(this.#theme.theme(), ['consentDialogOverlay', 'consentDialog']),
			this.#noStyle(),
			styles.backdrop
		)
	);

	readonly #topSheet = computed(() => {
		const { sheets } = this.#surface.state();
		return sheets[sheets.length - 1] ?? null;
	});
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
	/** @internal */
	protected readonly vendorSheet = computed(() => {
		const category = this.vendorCategory();
		return category ? panelVendorSheet(this.#sessionState(), category) : null;
	});
	/** @internal */
	protected readonly sheetTitle = computed(
		() => this.vendorSheet()?.title ?? ''
	);
	/** @internal */
	protected readonly sheetIntro = computed(
		() => this.vendorSheet()?.intro ?? null
	);
	/** @internal */
	protected readonly sheetCloseLabel = computed(
		() => this.vendorSheet()?.close ?? this.closeLabel()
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

	/** @internal */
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
		effect((onCleanup) => {
			if (this.cue() === 0) {
				return;
			}
			const timer = setTimeout(() => this.cue.set(0), CUE_MS);
			onCleanup(() => clearTimeout(timer));
		});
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
		inject(DestroyRef).onDestroy(() => {
			this.#cancelBannerFocus?.();
			this.#cancelBannerFocus = null;
		});
	}

	#claimed = false;
	#cancelBannerFocus: (() => void) | null = null;

	#scheduleFocusReturningBanner(): void {
		this.#cancelBannerFocus?.();
		this.#cancelBannerFocus = focusReturningBanner();
	}

	#followOpenRequest(): void {
		let requested = false;
		effect(() => {
			if (this.open() !== true) {
				requested = false;
				return;
			}
			if (
				requested ||
				this.#consent.isIABActive() ||
				this.#sessionState().settings === null
			) {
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
				this.session.closeSettings();
				if (kernel.getSnapshot().activeUI === 'banner') {
					this.#scheduleFocusReturningBanner();
				}
			});
		});
	}

	#followOpen(): void {
		afterRenderEffect((onCleanup) => {
			const backdrop = this.backdrop()?.nativeElement;
			const main = this.mainLayer();
			if (!(this.isOpen() && backdrop && main)) {
				return;
			}
			untracked(() => {
				this.#cancelBannerFocus?.();
				this.#cancelBannerFocus = null;
				let opener: Element | null = deepActiveElement(document);
				const kernel = this.#consent.kernel();
				const release = attachPageBlock(backdrop);
				const untrap = attachTopLayerTrap(main.element(), {
					initialFocus: main.heading(),
					returnFocus: () => {
						const target = opener;
						opener = null;
						if (kernel.getSnapshot().activeUI === 'banner') {
							this.#scheduleFocusReturningBanner();
						}
						return restoreFocus({
							fallbacks: RETURN_TARGETS,
							opener: target,
							root: main.element(),
						});
					},
				});
				onCleanup(() => {
					release();
					untrap();
				});
			});
		});
	}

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
				if (
					untracked(this.#sessionState).confirm &&
					session.getState().sheets.length === 0
				) {
					this.session.cancelOptBackIn();
					event.preventDefault();
					return;
				}
				const outcome = session.escape({ blocking: true, focusInside: true });
				if (outcome !== 'ignore') {
					event.preventDefault();
				}
				if (outcome === 'close-dialog') {
					this.session.closeSettings();
					if (this.open() !== undefined) {
						this.openChange.emit(false);
					}
				}
			};
			document.addEventListener('keydown', onKeyDown);
			onCleanup(() => document.removeEventListener('keydown', onKeyDown));
		});
	}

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

	/** @internal */
	protected cueKeys(cue: number): readonly number[] {
		return cue > 0 ? [cue] : [];
	}

	/** @internal */
	protected showCue(): void {
		this.#cueCount += 1;
		this.cue.set(this.#cueCount);
	}

	/** @internal */
	protected sessionControl(action: SurfaceAction): string | undefined {
		const id = this.#sessionState().settings?.controls[action];
		return id === SAVE_CONTROL ? undefined : id;
	}

	/** @internal */
	protected sessionLabel(action: SurfaceAction): string {
		const id = this.sessionControl(action);
		const shown =
			id === undefined ? undefined : this.session.text(`control.${id}`);
		return shown?.text ?? this.#sessionState().labels[action] ?? '';
	}

	/** @internal */
	protected sessionSlot(slot: SurfaceSlot): string {
		return this.#sessionState().slots[slot] ?? '';
	}

	/** @internal */
	protected sessionPrimary(action: SurfaceAction): boolean {
		const { settings } = this.#sessionState();
		const [lead] = settings?.equal ?? [];
		if (settings && lead !== undefined && settings.equal.includes(action)) {
			return settings.primaryActions.includes(lead);
		}
		return action === 'save';
	}

	/** @internal */
	protected sessionNeutral(action: SurfaceAction): boolean {
		const equal = this.#sessionState().settings?.equal ?? [];
		return action !== 'save' && !equal.includes(action);
	}

	/** @internal */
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

	/** @internal */
	protected sessionAct(action: SurfaceAction): void {
		this.session.act(action, 'settings');
		if (this.open() !== undefined) {
			this.openChange.emit(false);
		}
	}

	/** @internal */
	protected close(): void {
		this.session.closeSettings();
		if (this.open() !== undefined) {
			this.openChange.emit(false);
		}
	}

	/** @internal */
	protected popSheet(): void {
		this.#surface.session().popSheet();
	}

	/** @internal */
	protected openVendors(request: OpenVendorsRequest): void {
		this.#surface
			.session()
			.pushSheet(`${VENDOR_SHEET_PREFIX}${request.category}`, request.opener);
	}
}
