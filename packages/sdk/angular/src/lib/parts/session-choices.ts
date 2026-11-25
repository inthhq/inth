/**
 * The contract-2 parts the stock Privacy Choices surfaces render from a
 * session's envelope (impl/sdk.md §4.2), as React's `sessionParts` does:
 * the links on a surface (right links, first-layer objection switches,
 * each right's status and "Allow again", the two-step lift's
 * confirmation) and the envelope's switch rows in the category markup.
 *
 * @packageDocumentation
 */

import { NgTemplateOutlet } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	input,
} from '@angular/core';
import styles from '@inth/sdk/ui/styles/components/consent-dialog';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import switchStyles from '@inth/sdk/ui/styles/components/switch';
import type {
	SurfaceHost,
	SurfaceRowView,
	SurfaceSource,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import type {
	CarrierId,
	SurfaceControl,
} from '@inth/sdk/ui/utils/envelope-surface';

import { ConsentManager } from '../core/consent-manager';
import { ConsentTheme } from '../core/consent-theme';
import { resolveNoStyle } from '../core/no-style-scope';
import { ConsentSession } from '../shared/consent-session';
import { SessionBinding } from '../shared/session-binding';
import { ChoiceSwitch } from './choice-switch';
import { cx, slotPart } from './part-class-names.model';

/** One right link with whether it is exercised and which right of a group. */
interface RightEntry {
	readonly control: SurfaceControl;
	readonly exercised: boolean;
	readonly right: string | undefined;
}

/** What {@link SessionLinks} renders for one layer. @internal */
export interface SessionLinksView {
	readonly cancelText: string;
	readonly confirm: { readonly at: string; readonly time: string } | null;
	readonly confirmText: string;
	readonly confirmYesText: string;
	readonly exercisedText: string;
	readonly liftText: string;
	readonly objections: readonly SurfaceControl[];
	readonly rights: readonly RightEntry[];
}

/**
 * The links a layer shows, or `null` when it has none, so the surface
 * renders no empty links element (as React's `SessionLinks` renders none).
 *
 * @internal
 */
export const sessionLinksView = function sessionLinksView(
	state: SurfaceState | undefined,
	layer: 'first' | 'settings'
): SessionLinksView | null {
	if (!state) {
		return null;
	}
	const first = layer === 'first';
	const shown = first ? state.banner : null;
	const rights: readonly RightEntry[] = first
		? (shown?.rights ?? []).map((control) => ({
				control,
				exercised: (control.exercised?.length ?? 0) > 0,
				right: undefined,
			}))
		: state.rightEntries;
	const objections = shown?.objections ?? [];
	const { confirm } = state;
	if (rights.length + objections.length === 0 && (first || !confirm)) {
		return null;
	}
	const deadline = confirm ? new Date(confirm.deadline) : null;
	return {
		cancelText: state.cancelText,
		confirm: deadline && {
			at: deadline.toISOString(),
			time: deadline.toLocaleTimeString(state.text.language, {
				hour: '2-digit',
				minute: '2-digit',
			}),
		},
		confirmText: state.confirmText,
		confirmYesText: state.confirmYesText,
		exercisedText: state.exercisedText,
		liftText: state.liftText,
		objections,
		rights,
	};
};

/**
 * The envelope's links on a surface: the banner (`first`) shows its
 * first-layer rights and objection switches (never Close: the stock first
 * layer ends with its decision or acknowledgement); settings list each
 * right with its status, a separate "Allow again" and the two-step
 * confirmation. The surface renders it only for a layer
 * {@link sessionLinksView} returns a view for.
 *
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		'[attr.data-testid]':
			"layer() === 'first' ? 'consent-banner-links' : 'consent-dialog-links'",
	},
	imports: [ChoiceSwitch, SessionBinding],
	selector: 'div[inth-session-links]',
	template: `@let links = view();
		@for (
			entry of links.rights;
			track entry.control.id + ':' + (entry.right ?? '')
		) {
			<span [attr.class]="layer() === 'settings' ? cx(styles.right) : null">
				<button
					type="button"
					[attr.class]="rightLink().className"
					[attr.style]="rightLink().style"
					data-action="right"
					[attr.data-right]="entry.right ?? null"
					[attr.data-inth-control]="entry.control.id"
					[attr.data-inth-rights]="rights()"
					[attr.data-testid]="'consent-banner-right-link-' + entry.control.id"
					[inthSessionBind]="entry.control.id"
					[inthSessionLabel]="entry.control"
					(click)="pressRight(entry)"
				></button>
				@if (entry.exercised) {
					<output
						[attr.data-testid]="'consent-control-status-' + entry.control.id"
						>{{ ' ' + links.exercisedText }}</output
					>
					@if (layer() === 'settings') {
						<button
							type="button"
							[attr.class]="cx(styles.textButton)"
							[attr.data-testid]="
								'consent-control-lift-' + (entry.right ?? entry.control.id)
							"
							(click)="session?.lift(entry.control.id, entry.right)"
						>
							{{ links.liftText }}
						</button>
					}
				}
			</span>
		}
		@for (objection of links.objections; track objection.id) {
			<!-- The stock switch, small, as React's first layer renders it. -->
			<button
				type="button"
				role="switch"
				data-slot="switch"
				[attr.aria-checked]="objection.value === true ? 'true' : 'false'"
				[attr.aria-label]="label(objection)"
				[attr.class]="cx(switchStyles.root)"
				[attr.data-disabled]="objection.disabled === true ? '' : null"
				[attr.data-inth-carrier]="objectionCarrier(objection.id)"
				[attr.data-inth-control]="objection.id"
				[attr.data-size]="unstyled() ? null : 'small'"
				[attr.data-state]="objection.value === true ? 'checked' : 'unchecked'"
				[attr.data-testid]="'consent-banner-objection-' + objection.id"
				[disabled]="objection.disabled === true"
				[inthSessionBind]="objection.id"
				[inthSessionCarrier]="objectionCarrier(objection.id)"
				(click)="pressObjection(objection.id, objection.value !== true)"
				(keydown.enter)="
					$event.preventDefault();
					pressObjection(objection.id, objection.value !== true)
				"
			>
				<span
					data-slot="switch-track"
					[attr.class]="cx(switchStyles.track)"
					><span
						data-slot="switch-thumb"
						[attr.class]="cx(switchStyles.thumb)"
					></span
				></span>
			</button>
		}
		@if (layer() === 'settings') {
			@if (links.confirm; as confirm) {
				<output
					role="alert"
					[attr.data-deadline]="confirm.at"
					data-testid="consent-widget-confirm-lift"
					>{{ links.confirmText + ' '
					}}<time [attr.datetime]="confirm.at">{{ confirm.time }}</time
					><button
						type="button"
						[attr.class]="cx(styles.textButton)"
						data-testid="consent-widget-confirm-lift-yes"
						(click)="session?.confirmLift()"
					>
						{{ links.confirmYesText }}</button
					><button
						type="button"
						[attr.class]="cx(styles.textButton)"
						data-testid="consent-widget-confirm-lift-cancel"
						(click)="session?.cancelLift()"
					>
						{{ links.cancelText }}
					</button></output
				>
			}
		}`,
})
export class SessionLinks {
	readonly #consent = inject(ConsentManager);
	readonly #theme = inject(ConsentTheme);
	/** @internal */
	protected readonly session = inject(ConsentSession, { optional: true });

	/** The banner's first layer, or settings. */
	readonly layer = input.required<'first' | 'settings'>();
	/**
	 * Opens the choices a right of an alternative group lists; the banner
	 * passes its own, which opens them in place.
	 */
	readonly host = input<SurfaceHost | undefined>(undefined);
	readonly noStyle = input<boolean | undefined>(undefined);

	/** @internal */
	protected readonly styles = styles;
	/** @internal */
	protected readonly switchStyles = switchStyles;
	readonly #noStyle = resolveNoStyle(this.noStyle);
	/** @internal */
	protected readonly unstyled = this.#noStyle;

	/** @internal */
	protected readonly rights = computed(() =>
		this.#consent.snapshot().policyRule.rights.join(' ')
	);
	/** @internal */
	protected readonly rightLink = computed(() =>
		slotPart(
			'consentBannerRightLink',
			this.#theme.theme(),
			this.#noStyle(),
			surfaceStyles.rightLink
		)
	);
	/** What the links show, from {@link sessionLinksView}. */
	readonly view = input.required<SessionLinksView>();

	/** @internal */
	protected cx(...names: (string | undefined)[]): string | null {
		return cx(this.#noStyle(), ...names);
	}

	/** A control's label from the session's wording. @internal */
	protected label(control: SurfaceControl): string {
		return this.session?.state().text.label(control) ?? '';
	}

	/** A right link's title exercises the right (§4.2). @internal */
	protected pressRight(entry: RightEntry): void {
		this.session?.pressRight(
			entry.control.id,
			this.layer(),
			entry.right,
			this.host()
		);
	}

	/** A first-layer objection switch delivers its route once seen (§4.6). @internal */
	protected objectionCarrier(control: string): CarrierId {
		return `objection:${control}`;
	}

	/** A first-layer objection switch presses at once. @internal */
	protected pressObjection(control: string, value: boolean): void {
		void this.session?.press(control, { source: 'banner', value });
	}
}

/** The category group and stale note ids on each surface the rows render in. */
const SESSION_ROW_TEST_IDS = {
	'consent-banner': {
		group: 'consent-banner-category-group',
		stale: 'consent-banner-stale',
	},
	'consent-dialog': {
		group: 'consent-dialog-category-group',
		stale: 'consent-dialog-stale',
	},
} as const;

/**
 * The envelope's switch rows (impl/sdk.md §4.2) as the Privacy Choices
 * category group, as React's `SessionCategoryRows` renders them: purpose
 * rows with their note and nested operation, separate and step rows
 * always visible, so the render check finds every control, then the
 * objection switches. A switch stages in the settings draft that Save
 * commits; objection and step switches press at once. The host is the
 * group, so the surface renders it only while the session has rows
 * ({@link sessionRowsShown}); the stale note leads the group when asked.
 *
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		'[attr.class]': 'groupClass()',
		'[attr.data-testid]': 'testIds().group',
	},
	imports: [ChoiceSwitch, NgTemplateOutlet, SessionBinding],
	selector: 'div[inth-session-rows]',
	template: `@if (staleNote(); as note) {
			<output
				[attr.class]="cx(styles.note)"
				[attr.data-testid]="testIds().stale"
				>{{ note }}</output
			>
		}
		@for (row of rows(); track row.id) {
			<ng-container
				[ngTemplateOutlet]="rowTemplate"
				[ngTemplateOutletContext]="{ $implicit: row }"
			/>
		}
		<ng-template
			#rowTemplate
			let-row
		>
			<div
				[attr.class]="cx(styles.category)"
				[attr.data-category]="row.id"
				[attr.data-testid]="'consent-widget-accordion-item-' + row.id"
			>
				<div [attr.class]="cx(styles.categoryRow)">
					<div [attr.class]="cx(styles.categoryText)">
						<span
							[attr.class]="cx(styles.categoryName)"
							[attr.id]="nameId(row.id)"
							[attr.lang]="row.lang === language() ? null : row.lang"
							>{{ row.title }}</span
						>
						@if (row.description) {
							<span
								[attr.class]="cx(styles.categoryDescription)"
								[attr.id]="nameId(row.id) + '-description'"
								[attr.lang]="otherLang(row.descriptionLang)"
								[attr.data-testid]="'consent-widget-description-' + row.id"
								>{{ row.description }}</span
							>
						}
						@if (row.note) {
							<span
								[attr.class]="cx(styles.categoryDescription)"
								[attr.id]="nameId(row.id) + '-note'"
								[attr.lang]="otherLang(row.noteLang)"
								[attr.data-testid]="'consent-widget-note-' + row.id"
								>{{ row.note }}</span
							>
						}
					</div>
					<button
						inth-choice-switch
						[checked]="row.checked"
						[disabled]="row.disabled"
						[attr.aria-label]="row.title"
						[attr.aria-describedby]="describedBy(row)"
						[attr.data-inth-control]="row.id"
						[attr.data-testid]="'consent-widget-switch-' + row.id"
						[inthSessionBind]="row.id"
						(checkedChange)="session?.toggle(row.id, $event, source())"
					></button>
				</div>
				@if (row.children.length > 0) {
					<div
						[attr.class]="cx(expandStyles.group)"
						[attr.data-testid]="'consent-widget-nested-' + row.id"
					>
						@for (child of row.children; track child.id) {
							<ng-container
								[ngTemplateOutlet]="rowTemplate"
								[ngTemplateOutletContext]="{ $implicit: child }"
							/>
						}
					</div>
				}
			</div>
		</ng-template>`,
})
export class SessionRows {
	/** @internal */
	protected readonly session = inject(ConsentSession, { optional: true });

	/** The surface the rows render on, which names the group's test ids. */
	readonly surface = input.required<'consent-banner' | 'consent-dialog'>();
	/** Prefix for the rows' element ids, one per layer (SR-05). */
	readonly idPrefix = input.required<string>();
	/** The source the switches record under; settings' own when unset. */
	readonly source = input<SurfaceSource | undefined>(undefined);
	/** Lead the group with the session's stale note. */
	readonly stale = input(false);
	readonly noStyle = input<boolean | undefined>(undefined);

	/** @internal */
	protected readonly styles = styles;
	/** @internal */
	protected readonly expandStyles = expandStyles;
	readonly #noStyle = resolveNoStyle(this.noStyle);

	/** @internal */
	protected readonly testIds = computed(
		() => SESSION_ROW_TEST_IDS[this.surface()]
	);
	/** @internal */
	protected readonly rows = computed(
		() => this.session?.state().rowViews ?? []
	);
	/** @internal */
	protected readonly staleNote = computed(() =>
		this.stale() ? (this.session?.state().staleNote ?? null) : null
	);
	/** @internal */
	protected readonly language = computed(
		() => this.session?.state().text.language
	);
	/** @internal */
	protected readonly groupClass = computed(() =>
		cx(this.#noStyle(), expandStyles.group)
	);

	/** @internal */
	protected cx(...names: (string | undefined)[]): string | null {
		return cx(this.#noStyle(), ...names);
	}

	/** A row text's `lang`, when it is not the surface's (§5.4). @internal */
	protected otherLang(lang: string | undefined): string | null {
		return lang === undefined || lang === this.language() ? null : lang;
	}

	/** The switch's description: the purpose's description, then the row's note. @internal */
	protected describedBy(row: SurfaceRowView): string | null {
		const ids = [
			row.description ? `${this.nameId(row.id)}-description` : null,
			row.note ? `${this.nameId(row.id)}-note` : null,
		].filter((id) => id !== null);
		return ids.length > 0 ? ids.join(' ') : null;
	}

	/** A row's name id; its description's and note's add `-description` and `-note`. @internal */
	protected nameId(id: string): string {
		return `${this.idPrefix()}-row-${id.replaceAll(/[^\w-]/gu, '-')}`;
	}
}

/**
 * Whether a surface renders {@link SessionRows}: only while the session
 * has rows, as React's `SessionCategoryRows` renders no empty group.
 *
 * @internal
 */
export const sessionRowsShown = function sessionRowsShown(
	state: SurfaceState | undefined | null
): boolean {
	return (state?.rowViews.length ?? 0) > 0;
};
