/**
 * The statutory rights row: a segmented control for selling, sharing and
 * targeted ads, the confirmation that opting back in needs, and the GPC
 * note. Shared by the prompt's options and the dialog.
 *
 * @packageDocumentation
 */

import {
	afterRenderEffect,
	computed,
	Directive,
	ElementRef,
	inject,
	input,
	output,
	untracked,
	viewChild,
} from '@angular/core';
import type { Signal } from '@angular/core';
import type { RightOption } from '@inth/sdk/engine';
import {
	revealInScrollBody,
	scheduleReveal,
} from '@inth/sdk/ui/primitives/surface';
import styles from '@inth/sdk/ui/styles/components/consent-dialog';
import expandStyles from '@inth/sdk/ui/styles/components/consent-expand';
import type { AllThemeKeys } from '@inth/sdk/ui/theme';

import { ConsentTheme } from '../core/consent-theme';
import { resolveNoStyle } from '../core/no-style-scope';
import type { RowText } from './category-group';
import { CheckIcon } from './check-icon';
import { ChoiceButton } from './choice-button';
import { injectSurfaceSession } from './inject-surface-session';
import { bool, cx, slotPart } from './part-class-names.model';

/** Surfaces that render the rights row, by their test-id prefix. */
export type RightsRowSurface = 'consent-banner' | 'consent-dialog';

const OPTIONS: readonly RightOption[] = ['protect', 'allow'];

/** The row's test ids. */
export interface RightsRowTestIds {
	readonly row: string;
	readonly protect: string;
	readonly allow: string;
	readonly confirm: string;
	readonly confirmAllow: string;
	readonly confirmCancel: string;
}

/** The test ids of the row for `right` on `surface`. */
export const rightsRowTestIds = (
	surface: RightsRowSurface,
	right: string
): RightsRowTestIds => ({
	allow: `${surface}-right-option-${right}-allow`,
	confirm: `${surface}-confirm`,
	confirmAllow: `${surface}-confirm-allow`,
	confirmCancel: `${surface}-confirm-cancel`,
	protect: `${surface}-right-option-${right}-protect`,
	row: `${surface}-rights-row-${right}`,
});

/** What the rights row shows. */
export interface RightsRowModel {
	/** The right's key in element ids: `sale` for contract 1's row. */
	readonly idKey: string;
	readonly testIds: RightsRowTestIds;
	readonly title: RowText;
	/** Under the title, or in the note box while locked. */
	readonly description: RowText | null;
	/** Only the selected option can be chosen (GPC-03). */
	readonly locked: boolean;
	readonly selected: RightOption;
	/** The options group's accessible name. */
	readonly groupLabel: string;
	readonly protectLabel: string;
	readonly allowLabel: string;
	readonly confirm: {
		readonly open: boolean;
		readonly nudges: number;
		readonly title: string;
		readonly description: string | null;
		readonly cancel: string;
		readonly allow: string;
	};
}

/**
 * The rights row's markup (LAW-01, RIGHT-01..06): the title, a segmented
 * control of Opt out and Allow, and the confirmation that opting back in
 * needs, in place. Contract 1 feeds it from the kernel
 * ({@link SaleRightsRow}); contract 2 from the envelope (`envelopePanel`,
 * `SessionRightsRow`), so both draw the same DOM.
 */
const RIGHTS_ROW_TEMPLATE = `@let row = model();
		<div>
			<h3
				[attr.class]="cx(styles.rightTitle)"
				[attr.id]="ids().title"
				[attr.lang]="row.title.lang ?? null"
				[attr.dir]="row.title.dir ?? null"
			>
				{{ row.title.text }}
			</h3>
			@if (!row.locked && row.description) {
				<p
					[attr.class]="cx(styles.rightDescription)"
					[attr.id]="ids().description"
					[attr.lang]="row.description.lang ?? null"
					[attr.dir]="row.description.dir ?? null"
				>
					{{ row.description.text }}
				</p>
			}
		</div>
		@if (row.locked && row.description) {
			<div
				[attr.class]="cx(styles.note)"
				[attr.id]="ids().description"
				[attr.lang]="row.description.lang ?? null"
				[attr.dir]="row.description.dir ?? null"
			>
				<span>{{ row.description.text }}</span>
			</div>
		}
		<div
			[attr.class]="cx(styles.segmented)"
			role="group"
			[attr.aria-label]="row.groupLabel"
			[attr.aria-describedby]="row.description ? ids().description : null"
			[attr.data-selected]="row.selected === 'protect' ? '0' : '1'"
		>
			<span
				[attr.class]="cx(styles.segmentedThumb)"
				aria-hidden="true"
			></span>
			@for (option of options; track option) {
				<button
					type="button"
					[attr.class]="cx(styles.segmentedOption)"
					[attr.aria-pressed]="bool(row.selected === option)"
					[attr.aria-disabled]="
						row.locked && row.selected !== option ? 'true' : null
					"
					[attr.data-right-option]="option"
					[attr.data-testid]="row.testIds[option]"
					(click)="press(option)"
				>
					<span
						[attr.class]="cx(styles.segmentedCheck)"
						aria-hidden="true"
					>
						<svg
							inth-check-glyph
							[size]="13"
						></svg>
					</span>
					{{ option === 'protect' ? row.protectLabel : row.allowLabel }}
				</button>
			}
		</div>
		<div
			[attr.class]="cx(expandStyles.panel, styles.bleed)"
			[attr.id]="ids().panel"
			[attr.data-open]="bool(open())"
			[attr.inert]="open() ? null : ''"
		>
			<div [attr.class]="cx(expandStyles.inner)">
				<div
					#confirm
					[attr.class]="cx(styles.confirm)"
					role="group"
					[attr.aria-labelledby]="ids().confirmTitle"
					[attr.aria-describedby]="
						row.confirm.description ? ids().confirmDescription : null
					"
					[attr.data-nudged]="bool(nudges() > 0)"
					[attr.data-testid]="row.testIds.confirm"
				>
					<p
						[attr.class]="cx(styles.confirmTitle)"
						[attr.id]="ids().confirmTitle"
					>
						{{ row.confirm.title }}
					</p>
					<!-- Always there: contract 1 and the stock pack both describe it. -->
					<p
						[attr.class]="cx(styles.confirmDescription)"
						[attr.id]="ids().confirmDescription"
					>
						{{ row.confirm.description }}
					</p>
					<div [attr.class]="cx(styles.confirmActions)">
						<button
							#cancel
							inth-choice-button
							[variant]="'neutral'"
							[mode]="'stroke'"
							[attr.id]="ids().cancel"
							[attr.data-testid]="row.testIds.confirmCancel"
							(click)="cancelConfirm()"
						>
							{{ row.confirm.cancel }}
						</button>
						<button
							inth-choice-button
							[variant]="'neutral'"
							[mode]="'stroke'"
							[attr.data-testid]="row.testIds.confirmAllow"
							(click)="confirmAllow()"
						>
							{{ row.confirm.allow }}
						</button>
					</div>
				</div>
			</div>
		</div> `;

const RIGHTS_ROW_HOST = {
	'[attr.aria-labelledby]': 'ids().title',
	'[attr.class]': 'rowPart().className',
	'[attr.data-testid]': 'model().testIds.row',
	'[attr.style]': 'rowPart().style',
};

const RIGHTS_ROW_IMPORTS = [CheckIcon, ChoiceButton];

/**
 * What both rights rows share: the markup, focus that follows the
 * confirmation, and the nudge's shake. A subclass gives the row's
 * {@link RightsRowBase.model} and what its options do. The host is the
 * row's `<section>`.
 *
 * @internal
 */
@Directive()
export abstract class RightsRowBase {
	readonly #theme = inject(ConsentTheme);
	readonly #host = inject<ElementRef<HTMLElement>>(ElementRef);

	/**
	 * Prefix for the row's element ids. Each layer that renders the row
	 * passes its own, so `aria-labelledby` never resolves into another
	 * layer (SR-05).
	 */
	readonly idPrefix = input.required<string>();
	/** The theme slot that styles the row. */
	readonly slot = input<AllThemeKeys | undefined>(undefined);
	/** Drop the stock classes. Defaults to the surface's `noStyle`. */
	readonly noStyle = input<boolean | undefined>(undefined);
	/** Emits after the row recorded a choice, for the dialog's "Saved" cue. */
	readonly recorded = output();

	/** @internal */
	protected readonly styles = styles;
	/** @internal */
	protected readonly expandStyles = expandStyles;
	/** @internal */
	protected readonly options = OPTIONS;
	/** @internal */
	protected readonly bool = bool;

	readonly #noStyle = resolveNoStyle(this.noStyle);
	/** @internal */
	protected readonly surfaceSession = injectSurfaceSession();
	/** @internal */
	protected readonly session = this.surfaceSession.session;

	private readonly confirm = viewChild<ElementRef<HTMLElement>>('confirm');
	private readonly cancel = viewChild('cancel', { read: ElementRef });

	/** What the row shows. @internal */
	protected abstract readonly model: Signal<RightsRowModel>;
	/** An option was pressed. @internal */
	protected abstract press(option: RightOption): void;
	/** Allow in the confirmation. @internal */
	protected abstract confirmAllow(): void;
	/** Cancel in the confirmation. @internal */
	protected abstract cancelConfirm(): void;

	/** @internal */
	protected readonly open = computed(() => this.model().confirm.open);
	/** @internal */
	protected readonly nudges = computed(() =>
		this.open() ? this.model().confirm.nudges : 0
	);
	/** @internal */
	protected readonly ids = computed(() => {
		const prefix = `${this.idPrefix()}-${this.model().idKey}`;
		return {
			cancel: `${prefix}-confirm-cancel`,
			confirmDescription: `${prefix}-confirm-description`,
			confirmTitle: `${prefix}-confirm-title`,
			description: `${prefix}-description`,
			panel: `${prefix}-confirm`,
			title: `${prefix}-title`,
		};
	});
	/** @internal */
	protected readonly rowPart = computed(() =>
		slotPart(this.slot(), this.#theme.theme(), this.#noStyle(), styles.right)
	);

	constructor() {
		let wasOpen = false;
		let cancelReveal: (() => void) | undefined;
		// Focus follows the confirmation: Cancel when it opens (RIGHT-06), the
		// invoking Allow when it closes from inside it. After render, once the
		// panel is no longer inert.
		afterRenderEffect((onCleanup) => {
			const open = this.open();
			const confirm = this.confirm()?.nativeElement;
			untracked(() => {
				if (open && !wasOpen) {
					this.#cancelButton()?.focus({ preventScroll: true });
					// Bring the question into view in the scroll body only, once
					// it has started to open, unless the surface moved on
					// (RIGHT-07, LAY-05, PERM-16).
					const session = this.session();
					const { token } = session.getState();
					cancelReveal = scheduleReveal(
						() => {
							if (confirm) {
								revealInScrollBody(confirm);
							}
						},
						{ isCurrent: () => session.isCurrent(token) }
					);
				} else if (
					!open &&
					wasOpen &&
					confirm &&
					(confirm.contains(document.activeElement) ||
						document.activeElement === document.body)
				) {
					this.allowButton()?.focus({ preventScroll: true });
				}
				wasOpen = open;
			});
			onCleanup(() => {
				cancelReveal?.();
				cancelReveal = undefined;
			});
		});
		// Replay the shake on every nudge; the red ring stays until it closes.
		afterRenderEffect(() => {
			const nudges = this.nudges();
			const confirm = this.confirm()?.nativeElement;
			if (!confirm || nudges === 0) {
				return;
			}
			untracked(() => {
				confirm.dataset['nudged'] = 'false';
				void confirm.offsetWidth;
				confirm.dataset['nudged'] = 'true';
				this.#cancelButton()?.focus({ preventScroll: true });
			});
		});
	}

	/** @internal */
	protected cx(...names: (string | undefined)[]): string | null {
		return cx(this.#noStyle(), ...names);
	}

	#cancelButton(): HTMLElement | undefined {
		return this.cancel()?.nativeElement as HTMLElement | undefined;
	}

	/** The row's Allow option. @internal */
	protected allowButton(): HTMLElement | null {
		return this.#host.nativeElement.querySelector<HTMLElement>(
			'[data-right-option="allow"]'
		);
	}
}

/** @internal */
export { RIGHTS_ROW_HOST, RIGHTS_ROW_IMPORTS, RIGHTS_ROW_TEMPLATE };
