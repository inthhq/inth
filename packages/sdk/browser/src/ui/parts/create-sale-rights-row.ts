/**
 * The statutory rights row: a segmented control for selling, sharing and
 * targeted ads, the confirmation that opting back in needs, and the GPC
 * note. Shared by the banner's options and the dialog, as
 * `SaleRightsRow` is in `@inth/react`.
 *
 * @packageDocumentation
 * @internal
 */

import {
	resolvePrivacyChoicesCopy,
	resolveSaleAnnouncement,
	resolveSaleRight,
	resolveSaleRightCopy,
} from '@inth/sdk-core';
import type {
	RightOption,
	SaleAnnouncementOutcome,
	SaveUISource,
} from '@inth/sdk-core';
import {
	revealInScrollBody,
	scheduleReveal,
} from '@inth/sdk-ui/primitives/surface';

import { classes as styles } from '../../generated/ui/dialog';
import { classes as expandStyles } from '../../generated/ui/expand';
import type { BrowserSlotKey } from '../create-slot-applier';
import { checkIcon } from './check-icon';
import { consentButton } from './consent-button';
import { cx, el } from './el';
import type { PartProps, PartRef } from './el';
import {
	confirmSaleRightThen,
	getOptOutReceiptData,
	pressSaleRight,
} from './engine';
import { activeElementOf } from './focus-first-in';
import { rightsBundleOf } from './part-env.model';
import type { PartEnv } from './part-env.model';
import type { ViewEnv } from './view-env.model';

/** Surfaces that render the rights row, by their test-id prefix. */
export type RightsRowSurface = 'consent-banner' | 'consent-dialog';

/** What {@link createSaleRightsRow} renders each time. */
export interface SaleRightsRowProps {
	/** Prefix for the row's element ids, one per layer (SR-05). */
	idPrefix: string;
	testIdPrefix: RightsRowSurface;
	/** The site's name for `{business}`. */
	business?: string;
	uiSource?: SaveUISource;
	slotKey?: BrowserSlotKey;
	/** Called after the row recorded a choice, for the dialog's "Saved" cue. */
	onRecorded?: () => void;
}

/** One mounted rights row: render, then run its effects. */
export interface SaleRightsRow {
	render: (env: PartEnv, props: SaleRightsRowProps) => HTMLElement | null;
	/** Focus and reveal after the render is mounted. */
	after: (env: PartEnv) => void;
	dispose: () => void;
}

const OPTIONS: readonly RightOption[] = ['protect', 'allow'];

/** Text the row shows, with `lang` and `dir` when it is in another language than the surface (§5.4). */
export interface RightsRowText {
	text: string;
	lang?: string;
	dir?: string;
}

/** The row's test ids: the contract-1 sale row's, or one right's under contract 2. */
export interface RightsRowTestIds {
	row: string;
	protect: string;
	allow: string;
	confirm: string;
	confirmAllow: string;
	confirmCancel: string;
}

/** The test ids of the row for `right` on `surface` (`sale` for contract 1's sale row). */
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

/** What {@link createRightsRowView} renders each time. */
export interface RightsRowViewProps {
	/** Prefix for the row's element ids, one per layer (SR-05). */
	idPrefix: string;
	/** The right's key in element ids: `sale` for contract 1's row. */
	idKey: string;
	testIds: RightsRowTestIds;
	title: RightsRowText;
	/** Under the title, or in the note box while locked. */
	description?: RightsRowText | null;
	/** Only the selected option can be chosen (GPC-03). */
	locked: boolean;
	selected: RightOption;
	/** The options group's accessible name. */
	groupLabel: string;
	protectLabel: string;
	allowLabel: string;
	confirm: {
		open: boolean;
		nudges: number;
		title: string;
		description?: string | null;
		cancel: string;
		allow: string;
		onCancel: () => void;
		onAllow: () => void;
	};
	onPress: (option: RightOption) => void;
	/** Contract 2: binds the row to the right's control for the render check. */
	rowAttrs?: PartProps;
	slotKey?: BrowserSlotKey;
}

/** One mounted rights row view: render, then run its effects. */
export interface RightsRowView {
	render: (env: ViewEnv, props: RightsRowViewProps) => HTMLElement;
	/**
	 * Focus and reveal after the render is mounted, unless the surface moved
	 * on by then (`isCurrent`).
	 */
	after: (params: { isCurrent: () => boolean }) => void;
	dispose: () => void;
}

/**
 * The rights row's markup (LAW-01, RIGHT-01..06): the title, a segmented
 * control of Opt out and Allow, and the confirmation that opting back in
 * needs, in place. Contract 1 feeds it from the kernel
 * ({@link createSaleRightsRow}); contract 2 from the envelope
 * (`envelopePanel`), so both draw the same DOM.
 */
// oxlint-disable-next-line max-lines-per-function -- The row, its options and its confirmation stay together.
export const createRightsRowView =
	function createRightsRowView(): RightsRowView {
		const confirmRef: PartRef = { current: null };
		const cancelRef: PartRef = { current: null };
		const allowRef: PartRef = { current: null };
		let open = false;
		let nudges = 0;
		let wasOpen = false;
		let lastNudges = 0;
		let cancelReveal: (() => void) | undefined;

		const render = function render(
			env: ViewEnv,
			props: RightsRowViewProps
		): HTMLElement {
			const { noStyle } = env;
			const { confirm, description, idKey, idPrefix, locked, testIds } = props;
			({ open, nudges } = confirm);
			const ids = {
				cancel: `${idPrefix}-${idKey}-confirm-cancel`,
				confirmDescription: `${idPrefix}-${idKey}-confirm-description`,
				confirmTitle: `${idPrefix}-${idKey}-confirm-title`,
				description: `${idPrefix}-${idKey}-description`,
				panel: `${idPrefix}-${idKey}-confirm`,
				title: `${idPrefix}-${idKey}-title`,
			};
			const hasConfirmDescription =
				confirm.description !== undefined &&
				confirm.description !== null &&
				confirm.description !== '';
			const textAttrs = (text: RightsRowText) => ({
				dir: text.dir,
				lang: text.lang,
			});
			const row = el(
				'section',
				{
					'aria-labelledby': ids.title,
					class: cx(noStyle, styles.right),
					'data-testid': testIds.row,
					...props.rowAttrs,
				},
				el(
					'div',
					{},
					el(
						'h3',
						{
							class: cx(noStyle, styles.rightTitle),
							id: ids.title,
							...textAttrs(props.title),
						},
						props.title.text
					),
					locked || !description
						? null
						: el(
								'p',
								{
									class: cx(noStyle, styles.rightDescription),
									id: ids.description,
									...textAttrs(description),
								},
								description.text
							)
				),
				locked && description
					? el(
							'div',
							{
								class: cx(noStyle, styles.note),
								id: ids.description,
								...textAttrs(description),
							},
							el('span', {}, description.text)
						)
					: null,
				el(
					'div',
					{
						'aria-describedby': description ? ids.description : undefined,
						'aria-label': props.groupLabel,
						class: cx(noStyle, styles.segmented),
						'data-selected': props.selected === 'protect' ? '0' : '1',
						role: 'group',
					},
					el('span', {
						'aria-hidden': 'true',
						class: cx(noStyle, styles.segmentedThumb),
					}),
					...OPTIONS.map((option) => {
						const pressed = props.selected === option;
						return el(
							'button',
							{
								'aria-disabled': locked && !pressed ? 'true' : undefined,
								'aria-pressed': pressed ? 'true' : 'false',
								class: cx(noStyle, styles.segmentedOption),
								'data-right-option': option,
								'data-testid': testIds[option],
								on: { click: () => props.onPress(option) },
								ref: option === 'allow' ? allowRef : undefined,
								type: 'button',
							},
							el(
								'span',
								{
									'aria-hidden': 'true',
									class: cx(noStyle, styles.segmentedCheck),
								},
								checkIcon(13)
							),
							option === 'protect' ? props.protectLabel : props.allowLabel
						);
					})
				),
				el(
					'div',
					{
						class: cx(noStyle, expandStyles.panel, styles.bleed),
						'data-open': open ? 'true' : 'false',
						id: ids.panel,
						inert: !open,
					},
					el(
						'div',
						{ class: cx(noStyle, expandStyles.inner) },
						el(
							'div',
							{
								'aria-describedby': hasConfirmDescription
									? ids.confirmDescription
									: undefined,
								'aria-labelledby': ids.confirmTitle,
								class: cx(noStyle, styles.confirm),
								'data-nudged': nudges > 0 ? 'true' : 'false',
								'data-testid': testIds.confirm,
								ref: confirmRef,
								role: 'group',
							},
							el(
								'p',
								{
									class: cx(noStyle, styles.confirmTitle),
									id: ids.confirmTitle,
								},
								confirm.title
							),
							hasConfirmDescription
								? el(
										'p',
										{
											class: cx(noStyle, styles.confirmDescription),
											id: ids.confirmDescription,
										},
										confirm.description
									)
								: null,
							el(
								'div',
								{ class: cx(noStyle, styles.confirmActions) },
								consentButton({
									attrs: {
										'data-testid': testIds.confirmCancel,
										id: ids.cancel,
										on: { click: () => confirm.onCancel() },
										ref: cancelRef,
									},
									children: [confirm.cancel],
									env,
									mode: 'stroke',
									variant: 'neutral',
								}),
								consentButton({
									attrs: {
										'data-testid': testIds.confirmAllow,
										on: { click: () => confirm.onAllow() },
									},
									children: [confirm.allow],
									env,
									mode: 'stroke',
									variant: 'neutral',
								})
							)
						)
					)
				)
			);
			return props.slotKey ? env.ctx.slot(row, props.slotKey) : row;
		};

		const after: RightsRowView['after'] = ({ isCurrent }) => {
			const confirm = confirmRef.current;
			// Focus follows the confirmation: Cancel when it opens (RIGHT-06),
			// the invoking Allow when it closes from inside it.
			if (open && !wasOpen) {
				cancelRef.current?.focus({ preventScroll: true });
				// Bring the question into view in the scroll body only, once it
				// has started to open, unless the surface moved on (RIGHT-07,
				// LAY-05, PERM-16).
				cancelReveal?.();
				cancelReveal = scheduleReveal(
					() => {
						if (confirm) {
							revealInScrollBody(confirm);
						}
					},
					{ isCurrent }
				);
			} else if (!open && wasOpen && confirm) {
				const active = activeElementOf(confirm);
				if (!active || confirm.contains(active) || active === document.body) {
					allowRef.current?.focus({ preventScroll: true });
				}
			}
			wasOpen = open;
			// Replay the shake on every nudge; the red ring stays until it closes.
			if (confirm && nudges > 0 && nudges !== lastNudges) {
				confirm.dataset.nudged = 'false';
				void confirm.offsetWidth;
				confirm.dataset.nudged = 'true';
				cancelRef.current?.focus({ preventScroll: true });
			}
			lastNudges = nudges;
		};

		return {
			after,
			dispose() {
				cancelReveal?.();
			},
			render,
		};
	};

/**
 * The sale row (LAW-01, RIGHT-01..06, GPC-03, GPC-04). Refusing applies in
 * one press; allowing a refusal, or any grant under opt-in, opens the
 * confirmation in place and records nothing until the visitor confirms
 * (LAW-02). Pressing Allow again while it is open nudges (RIGHT-04).
 * Renders nothing when the policy has no category that decides sale.
 */
export const createSaleRightsRow =
	function createSaleRightsRow(): SaleRightsRow {
		const view = createRightsRowView();

		const render = function render(
			env: PartEnv,
			props: SaleRightsRowProps
		): HTMLElement | null {
			const { kernel, snapshot, t, session, state } = env;
			const right = resolveSaleRight(snapshot);
			if (!right.available || right.category === null) {
				return null;
			}
			const open = state.confirmation?.right === 'sale';
			const nudges = open ? (state.confirmation?.nudges ?? 0) : 0;
			const { model } = snapshot.evaluationPolicy;
			const bundle = rightsBundleOf(snapshot, getOptOutReceiptData(kernel));
			const copy = resolveSaleRightCopy(t, {
				bundle,
				business: props.business,
				locked: right.locked,
				model,
				selected: right.selected,
				source: right.source,
			});
			const { nudge } = resolvePrivacyChoicesCopy(t);
			/** Say what was recorded, ending in "Saved." (LAW-04). */
			const recorded = (outcome: SaleAnnouncementOutcome) => {
				session.announce(
					resolveSaleAnnouncement(t, { bundle, model, outcome })
				);
				props.onRecorded?.();
			};
			const press = (option: RightOption) => {
				const { outcome } = pressSaleRight(kernel, option, {
					uiSource: props.uiSource,
				});
				if (outcome === 'nudge') {
					session.announce(nudge);
				} else if (outcome === 'apply-protect') {
					recorded('protect');
				} else if (outcome === 'apply-allow') {
					recorded('allow');
				} else if (outcome === 'record-default') {
					recorded('recorded');
				}
			};
			return view.render(env, {
				allowLabel: copy.allow,
				confirm: {
					allow: copy.confirmAllow,
					cancel: copy.confirmCancel,
					description: copy.confirmDescription,
					nudges,
					onAllow: () => {
						confirmSaleRightThen(
							kernel,
							{ translations: t, uiSource: props.uiSource },
							() => recorded('allow')
						);
					},
					onCancel: () => session.closeConfirmation(),
					open,
					title: copy.confirmTitle,
				},
				description: { text: copy.description },
				groupLabel: copy.groupLabel,
				idKey: 'sale',
				idPrefix: props.idPrefix,
				locked: right.locked,
				onPress: press,
				protectLabel: copy.protect,
				selected: right.selected,
				slotKey: props.slotKey,
				testIds: rightsRowTestIds(props.testIdPrefix, 'sale'),
				title: { text: copy.title },
			});
		};

		return {
			after(env) {
				const { session } = env;
				const { token } = session.getState();
				view.after({ isCurrent: () => session.isCurrent(token) });
			},
			dispose: view.dispose,
			render,
		};
	};
