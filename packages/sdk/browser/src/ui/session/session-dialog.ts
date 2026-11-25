/**
 * The contract-2 "Your Privacy Choices" dialog: #145's dialog card (one
 * column whose body is the only scroller) with the session's settings,
 * the rights first, then the switch rows, and the settings actions in
 * its footer. The class names and stylesheets come from the dialog module
 * (`inth.choices-dialog.js` on a script tag), so it loads when it first
 * opens, as the contract-1 dialog does.
 *
 * @packageDocumentation
 * @internal
 */

import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk-core/runtime/page-globals';
import type { SurfaceHost } from '@inth/sdk-ui/utils/envelope-controller';
import type { SurfaceAction } from '@inth/sdk-ui/utils/envelope-surface';

import { classes as expandStyles } from '../../generated/ui/expand';
import { classes as surfaceStyles } from '../../generated/ui/surface';
import { cx, el, icon } from '../parts/el';
import type { PartRef } from '../parts/el';
import {
	actionGroups,
	bound,
	categoryRows,
	settingsLinks,
} from './session-parts';
import type { ClassMap, SessionEnv } from './session-parts';

/** What one render of the dialog takes. */
export interface SessionDialogParams {
	env: SessionEnv;
	/** The dialog's class names (`generated/ui/dialog`). */
	styles: ClassMap;
	host: SurfaceHost;
	phone: boolean;
	idPrefix: string;
	refs: { card: PartRef; title: PartRef; body: PartRef };
}

/** The footer button test ids, as #145's dialog names them. */
const DIALOG_BUTTON: Record<SurfaceAction, string> = {
	accept: 'consent-dialog-accept-all',
	customize: 'consent-dialog-customize-button',
	dismiss: 'consent-dialog-dismiss-button',
	reject: 'consent-dialog-reject-all',
	save: 'consent-dialog-save-button',
};

/** The dialog for one render; `mountSessionUI` morphs it and runs its effects. */
// oxlint-disable-next-line max-lines-per-function -- The tree mirrors `createConsentDialog`'s.
export const buildSessionDialog = function buildSessionDialog(
	params: SessionDialogParams
): HTMLElement {
	const { env, host, styles, refs } = params;
	const { noStyle, state } = env;
	const { text } = state;
	const titleId = `${params.idPrefix}-title`;
	const settings = () => env.now().actions;
	const title =
		text.slot('settingsLink.label')?.text ?? state.labels.customize ?? '';
	return bound(
		'surface',
		el(
			'div',
			{
				[SURFACE_ROOT_ATTRIBUTE]: 'dialog',
				class: cx(noStyle, styles.backdrop),
				'data-container': state.container ?? undefined,
				'data-layout': params.phone ? 'phone' : 'desktop',
				'data-testid': 'consent-dialog-root',
				dir: text.dir,
				lang: text.language,
			},
			el(
				'section',
				{
					'aria-labelledby': titleId,
					'aria-modal': 'true',
					class: cx(noStyle, styles.card),
					'data-state': 'open',
					'data-testid': 'consent-dialog-card',
					ref: refs.card,
					role: 'dialog',
					style: '--consent-dialog-depth: 0;',
				},
				el(
					'header',
					{
						class: cx(noStyle, styles.header),
						'data-testid': 'consent-dialog-header',
					},
					el(
						'div',
						{},
						el(
							'h2',
							{
								class: cx(noStyle, styles.title),
								'data-testid': 'consent-dialog-title',
								id: titleId,
								ref: refs.title,
								tabindex: '-1',
							},
							title
						)
					),
					el(
						'button',
						{
							'aria-label': state.cancelText,
							class: cx(noStyle, styles.close),
							'data-testid': 'consent-dialog-close',
							on: { click: () => env.controller.closeSettings(host) },
							type: 'button',
						},
						icon(16, ['M18 6 6 18M6 6l12 12'])
					)
				),
				el(
					'div',
					{
						class: cx(noStyle, expandStyles.scroll, styles.body),
						'data-testid': 'consent-dialog-content',
						ref: refs.body,
					},
					// The rights first (§4.6), then the settings rows.
					...settingsLinks(env, {
						actions: settings,
						dialog: styles,
						host,
						rightLink: surfaceStyles.rightLink,
					}),
					categoryRows(env, {
						actions: settings,
						dialog: styles,
						expand: expandStyles,
						idPrefix: `${params.idPrefix}-main`,
						stale: false,
						surface: 'consent-dialog',
					})
				),
				el(
					'footer',
					{
						class: cx(noStyle, styles.footer),
						'data-testid': 'consent-dialog-footer',
					},
					el(
						'div',
						{ class: cx(noStyle, styles.footerActions) },
						...(state.settings
							? actionGroups(env, {
									actions: state.settings,
									groupClass: styles.footerActions,
									groupTestId: undefined,
									// Reject and Accept read as a quiet pair beside Save,
									// as #145's dialog draws them.
									look: (action) =>
										action === 'save'
											? undefined
											: { mode: 'stroke', variant: 'neutral' },
									onAction: (action) => settings().act(action, host),
									primary: (action) => action === 'save',
									shows: (action) =>
										action === 'accept' ||
										action === 'reject' ||
										action === 'save',
									testId: (action) => DIALOG_BUTTON[action],
									wrapEqualOnly: true,
								})
							: [])
					)
				)
			)
		)
	);
};
