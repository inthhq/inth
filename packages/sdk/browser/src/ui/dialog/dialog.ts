/**
 * Presentational parts, class names and stylesheets for the "Your Privacy
 * Choices" dialog.
 *
 * @packageDocumentation
 * @internal
 */

import { classes as styles } from '../../generated/ui/dialog';
import { classes as expandStyles } from '../../generated/ui/expand';
import { checkIcon } from '../parts/check-icon';
import { consentButton } from '../parts/consent-button';
import { createCategoryGroupView as createCategoryGroupViewPart } from '../parts/create-category-group';
import {
	createRightsRowView as createRightsRowViewPart,
	rightsRowTestIds as rightsRowTestIdsPart,
} from '../parts/create-sale-rights-row';
import { cx, el, icon, owned } from '../parts/el';
import type { PartChild, PartRef } from '../parts/el';
import type { PresentationEntry } from '../parts/presentation.model';
import type { ViewEnv } from '../parts/view-env.model';
import { OPTIONS_SHEETS } from './options-sheets';

/** The dialog's class names and stylesheets. */
export const presentation: PresentationEntry = {
	classes: styles,
	sheets: OPTIONS_SHEETS,
};

// Local bindings (not bare `export ... from`) keep Rspack's ESM namespace
// chunk from omitting their imports.
export const createCategoryGroupView = createCategoryGroupViewPart;
export const createRightsRowView = createRightsRowViewPart;
export const rightsRowTestIds = rightsRowTestIdsPart;

const closeIcon = () => icon(16, ['M18 6 6 18M6 6l12 12']);

export interface LayerParams {
	env: ViewEnv;
	layerRef: PartRef;
	titleRef: PartRef;
	bodyRef: PartRef;
	statusRef: PartRef;
	idPrefix: string;
	title: string;
	intro: string | null;
	closeLabel: string;
	onClose: () => void;
	footer: PartChild[];
	nested: boolean;
	top: boolean;
	closing: boolean;
	depth: number;
	eu: boolean;
	sheetId?: string;
	children: PartChild[];
}

/**
 * One card: the main dialog or a phone sheet. Only the top layer is modal;
 * a covered parent is inert, dims and steps back.
 */
export const layer = function layer(params: LayerParams): HTMLElement {
	const { env, nested } = params;
	const { noStyle } = env;
	const { slot } = env.ctx;
	const titleId = `${params.idPrefix}-title`;
	return slot(
		el(
			'section',
			{
				'aria-labelledby': titleId,
				'aria-modal': params.top && !params.closing ? 'true' : undefined,
				class: cx(noStyle, styles.card),
				'data-nested': nested ? 'true' : undefined,
				'data-nested-open': params.depth > 0 ? '' : undefined,
				'data-regime': params.eu ? 'eu' : 'us',
				'data-sheet': params.sheetId,
				'data-state': params.closing ? 'closed' : 'open',
				'data-testid': nested ? 'consent-dialog-sheet' : 'consent-dialog-card',
				inert: !params.top || params.closing,
				ref: params.layerRef,
				role: 'dialog',
				style: `--consent-dialog-depth: ${params.depth};`,
			},
			slot(
				el(
					'header',
					{
						class: cx(noStyle, styles.header),
						'data-testid': nested ? undefined : 'consent-dialog-header',
					},
					el(
						'div',
						{},
						slot(
							el(
								'h2',
								{
									class: cx(noStyle, styles.title),
									'data-testid': nested ? undefined : 'consent-dialog-title',
									id: titleId,
									ref: params.titleRef,
									tabindex: '-1',
								},
								params.title
							),
							'consentDialogTitle'
						),
						params.intro
							? slot(
									el(
										'p',
										{
											class: cx(noStyle, styles.intro),
											'data-testid': nested
												? undefined
												: 'consent-dialog-intro',
										},
										params.intro
									),
									'consentDialogDescription'
								)
							: null
					),
					el(
						'button',
						{
							'aria-label': params.closeLabel,
							class: cx(noStyle, styles.close),
							'data-testid': nested
								? 'consent-dialog-sheet-close'
								: 'consent-dialog-close',
							on: { click: params.onClose },
							type: 'button',
						},
						closeIcon()
					)
				),
				'consentDialogHeader'
			),
			slot(
				el(
					'div',
					{
						class: cx(noStyle, expandStyles.scroll, styles.body),
						'data-testid': nested ? undefined : 'consent-dialog-content',
						ref: params.bodyRef,
					},
					...params.children
				),
				'consentDialogContent'
			),
			slot(
				el(
					'footer',
					{
						class: cx(noStyle, styles.footer),
						'data-testid': nested ? undefined : 'consent-dialog-footer',
					},
					...params.footer
				),
				'consentDialogFooter'
			),
			owned(
				el('div', {
					class: cx(noStyle, styles.visuallyHidden),
					'data-testid': nested ? undefined : 'consent-dialog-status',
					ref: params.statusRef,
				})
			)
		),
		nested ? 'consentDialogSheet' : 'consentDialogCard'
	);
};

/** Done button with transient "Saved" cue. */
export const doneButton = function doneButton(
	env: ViewEnv,
	params: {
		cue: number;
		label: string;
		cueLabel: string;
		testId: 'consent-dialog-done' | 'consent-dialog-sheet-done';
		onClick: () => void;
	}
): PartChild[] {
	const { noStyle } = env;
	return [
		el(
			'span',
			{ 'aria-hidden': 'true', class: cx(noStyle, styles.cueSlot) },
			params.cue > 0
				? el(
						'span',
						{
							class: cx(noStyle, styles.savedCue),
							'data-testid': 'consent-dialog-saved-cue',
						},
						checkIcon(),
						params.cueLabel
					)
				: null
		),
		consentButton({
			attrs: {
				'data-cue': params.cue > 0 ? 'true' : undefined,
				'data-testid': params.testId,
				on: { click: params.onClick },
			},
			children: [
				el(
					'span',
					{ 'aria-hidden': 'true', class: cx(noStyle, styles.doneCheck) },
					checkIcon()
				),
				params.label,
			],
			className: noStyle ? undefined : styles.done,
			env,
			isPrimary: true,
			slotKey: 'consentDialogDoneButton',
		}),
	];
};
