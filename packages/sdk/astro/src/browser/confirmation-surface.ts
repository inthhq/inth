/**
 * Native Astro standalone `<OptOutConfirmation />` surface, loaded lazily only
 * when `[data-inth-opt-out-confirmation-host]` is present on the page and an
 * opt-out confirmation opens. Zero framework island required.
 *
 * @internal
 */

import type { ConsentKernel } from '@inth/sdk/engine';
import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
import { getKernelSession, resolveSessionOptOut } from '@inth/sdk/session';
import type { ConsentSession } from '@inth/sdk/session';
import {
	claimOptOutConfirmationHost,
	closeOptOutConfirmation,
	isOptOutConfirmationOpen,
	showConsentSurface,
	subscribeOptOutConfirmation,
	takeOptOutConfirmationOpener,
} from '@inth/sdk/surface-actions';
import {
	resolveOptOutCopy,
	resolveOptOutLink,
	resolveOptOutReceiptSentence,
	resolvePreferenceControlLabels,
	resolveSurfaceTranslations,
} from '@inth/sdk/surface-state';
import { onDialogDismiss } from '@inth/sdk/ui/primitives/dialog';
import buttonStyles from '@inth/sdk/ui/styles/components/button';
import styles from '@inth/sdk/ui/styles/components/opt-out-confirmation';
import * as widgetSheet from '@inth/sdk/ui/styles/sheets/widget';
import type { Theme } from '@inth/sdk/ui/theme';
import { getTextDirection } from '@inth/sdk/ui/utils';
import { setupFocusTrap, setupScrollLock } from '@inth/sdk/ui/utils/dom';
import {
	formatOptOutRecordedAt,
	resolveOptOutConfirmationOpen,
	resolveOptOutStatusText,
	restoreOptOutConfirmationOpener,
} from '@inth/sdk/ui/utils/opt-out-confirmation';

import { resolveSlotBinding } from '../banner/theme-slots.model';
import type { InthResolvedOptions } from '../inth-options.model';
import { isIabPolicy } from '../libs/iab-unavailable.model';
import { insertSheets } from '../parts/insert-sheets';
import { insertPartsSheets } from '../parts/parts-sheets';
import { patchElement } from '../parts/patch-element';
import { h } from '../parts/vnode.model';
import type { VElement } from '../parts/vnode.model';

export interface OptOutConfirmationSurface {
	sync: () => void;
	dispose: () => void;
}

export interface OptOutConfirmationSurfaceOptions {
	kernel: ConsentKernel;
	options: InthResolvedOptions;
	theme?: () => Theme | undefined;
	nonce?: string;
}

const HOST_SELECTOR = '[data-inth-opt-out-confirmation-host]';

const readHostDisableAnimation = (options: InthResolvedOptions): boolean => {
	const value = document
		.querySelector(HOST_SELECTOR)
		?.getAttribute('data-disable-animation');
	if (value === 'true') {
		return true;
	}
	if (value === 'false') {
		return false;
	}
	return options.disableAnimation === true;
};

/**
 * Mount the native opt-out confirmation controller for a page carrying
 * `<OptOutConfirmation />` (`[data-inth-opt-out-confirmation-host]`).
 */
export const attachOptOutConfirmationSurface =
	function attachOptOutConfirmationSurface(
		surfaceOptions: OptOutConfirmationSurfaceOptions
	): OptOutConfirmationSurface {
		const { kernel, options } = surfaceOptions;
		const token = Symbol('AstroOptOutConfirmation');
		const releaseHost = claimOptOutConfirmationHost(kernel, token);

		if (options.inlineStyles !== false) {
			insertPartsSheets(surfaceOptions.nonce);
			insertSheets([widgetSheet], surfaceOptions.nonce);
		}

		let overlay: HTMLElement | null = null;
		let positioner: HTMLElement | null = null;
		let opener: HTMLElement | null = null;
		let releaseDismiss: (() => void) | null = null;
		let releaseTrap: (() => void) | null = null;
		let releaseScroll: (() => void) | null = null;
		let restoreTimer: ReturnType<typeof setTimeout> | undefined;
		let disposed = false;

		const teardownView = (restoreFocus = true): void => {
			releaseDismiss?.();
			releaseDismiss = null;
			releaseTrap?.();
			releaseTrap = null;
			releaseScroll?.();
			releaseScroll = null;
			overlay?.remove();
			overlay = null;
			positioner?.remove();
			positioner = null;
			if (opener) {
				const target = opener;
				opener = null;
				clearTimeout(restoreTimer);
				if (restoreFocus) {
					restoreTimer = restoreOptOutConfirmationOpener(kernel, target);
				}
			}
		};

		const close = (): void => {
			closeOptOutConfirmation(kernel);
		};

		const onRootClick = (event: Event): void => {
			const target = event.target as Element | null;
			if (target?.closest('[data-testid="opt-out-confirmation-done-button"]')) {
				event.preventDefault();
				close();
				return;
			}
			if (
				target?.closest('[data-testid="opt-out-confirmation-preferences-link"]')
			) {
				event.preventDefault();
				showConsentSurface(kernel, 'dialog');
			}
		};

		const renderTree = (): VElement => {
			const snapshot = kernel.getSnapshot();
			const session = getKernelSession(kernel) as ConsentSession | null;
			const receipt = resolveSessionOptOut(session, snapshot);
			const language =
				session?.view?.wording?.language ??
				snapshot.translations?.language ??
				options.i18n?.locale ??
				'en';
			const dir = getTextDirection(language);
			const translations = resolveSurfaceTranslations(snapshot);
			const optOutCopy = resolveOptOutCopy(translations);
			const optOutLink = resolveOptOutLink(
				translations,
				options.presentation?.optOutLink
			);
			const controls = resolvePreferenceControlLabels(translations);
			const sentence = resolveOptOutReceiptSentence(translations, receipt);
			const statusText = resolveOptOutStatusText(optOutCopy, receipt.via);
			const disableAnimation = readHostDisableAnimation(options);
			const theme = surfaceOptions.theme
				? surfaceOptions.theme()
				: options.theme;

			const rootSlot = resolveSlotBinding(
				theme,
				'optOutConfirmation',
				styles.container
			);
			const cardSlot = resolveSlotBinding(
				theme,
				'optOutConfirmationCard',
				styles.card
			);
			const doneSlot = resolveSlotBinding(
				theme,
				'buttonPrimary',
				buttonStyles.button
			);

			const details =
				receipt.at !== null || receipt.reference !== null
					? h(
							'dl',
							{
								class: styles.receipt,
								'data-testid': 'opt-out-confirmation-receipt',
							},
							receipt.at === null
								? null
								: h(
										'div',
										{ class: styles.receiptRow },
										h(
											'dt',
											{ class: styles.receiptLabel },
											optOutCopy.recordedLabel
										),
										h(
											'dd',
											{ class: styles.receiptValue },
											h(
												'time',
												{
													'data-testid': 'opt-out-confirmation-recorded-at',
													datetime: new Date(receipt.at).toISOString(),
												},
												formatOptOutRecordedAt(receipt.at, language)
											)
										)
									),
							receipt.reference === null
								? null
								: h(
										'div',
										{ class: styles.receiptRow },
										h(
											'dt',
											{ class: styles.receiptLabel },
											optOutCopy.referenceLabel
										),
										h(
											'dd',
											{ class: styles.receiptValue },
											h(
												'code',
												{
													class: styles.reference,
													'data-testid': 'opt-out-confirmation-reference',
												},
												receipt.reference
											)
										)
									)
						)
					: null;

			return h(
				'div',
				{
					class: styles.root,
					'data-disable-animation': disableAnimation ? '' : undefined,
					'data-state': 'open',
					dir,
				},
				h(
					'div',
					{
						[SURFACE_ROOT_ATTRIBUTE]: 'dialog',
						'aria-describedby': 'opt-out-confirmation-description',
						'aria-labelledby': 'opt-out-confirmation-title',
						'aria-modal': 'true',
						class: rootSlot.class || undefined,
						'data-state': 'open',
						'data-testid': 'opt-out-confirmation-root',
						dir,
						lang: language,
						role: 'dialog',
						style: rootSlot.style,
						tabindex: '-1',
					},
					h(
						'div',
						{
							class: cardSlot.class || undefined,
							'data-testid': 'opt-out-confirmation-card',
							style: cardSlot.style,
							tabindex: '-1',
						},
						h(
							'div',
							{
								class: styles.header,
								'data-testid': 'opt-out-confirmation-header',
							},
							h(
								'h2',
								{
									class: styles.title,
									'data-testid': 'opt-out-confirmation-title',
									id: 'opt-out-confirmation-title',
								},
								optOutLink.label
							)
						),
						h(
							'p',
							{
								class: styles.status,
								'data-testid': 'opt-out-confirmation-status',
								role: 'status',
							},
							statusText
						),
						h(
							'p',
							{
								class: styles.description,
								'data-testid': 'opt-out-confirmation-description',
								id: 'opt-out-confirmation-description',
							},
							sentence
						),
						details,
						h(
							'div',
							{
								class: styles.footer,
								'data-testid': 'opt-out-confirmation-footer',
							},
							h(
								'button',
								{
									class: doneSlot.class || undefined,
									'data-mode': 'filled',
									'data-size': 'small',
									'data-testid': 'opt-out-confirmation-done-button',
									'data-variant': 'primary',
									style: doneSlot.style,
									type: 'button',
								},
								optOutCopy.done
							),
							h(
								'a',
								{
									class: styles.preferencesLink,
									'data-testid': 'opt-out-confirmation-preferences-link',
									href: '#inth-preferences',
								},
								controls.preferences
							)
						)
					)
				)
			);
		};

		const sync = (): void => {
			if (disposed) {
				return;
			}
			const snapshot = kernel.getSnapshot();
			const session = getKernelSession(kernel) as ConsentSession | null;
			const receipt = resolveSessionOptOut(session, snapshot);
			const hasHost = document.querySelector(HOST_SELECTOR) !== null;
			const open =
				hasHost &&
				resolveOptOutConfirmationOpen({
					activeUI: snapshot.activeUI ?? 'none',
					confirmationOpen: isOptOutConfirmationOpen(kernel),
					honored: receipt.honored,
					isIab: isIabPolicy(snapshot),
					sheetsReady: true,
				});

			if (!open) {
				if (positioner || overlay) {
					teardownView();
				}
				return;
			}

			if (
				(positioner && !positioner.isConnected) ||
				(overlay && !overlay.isConnected)
			) {
				teardownView(false);
			}

			const captured = takeOptOutConfirmationOpener(kernel);
			if (captured) {
				opener = captured;
			}

			const tree = renderTree();
			if (positioner) {
				patchElement(positioner, tree);
			} else {
				if (options.inlineStyles !== false) {
					insertPartsSheets(surfaceOptions.nonce);
					insertSheets([widgetSheet], surfaceOptions.nonce);
				}
				overlay = document.createElement('div');
				overlay.className = styles.overlay;
				overlay.setAttribute('aria-hidden', 'true');
				if (readHostDisableAnimation(options)) {
					overlay.setAttribute('data-disable-animation', '');
				}
				overlay.setAttribute('data-state', 'open');
				overlay.setAttribute('data-testid', 'opt-out-confirmation-overlay');
				overlay.setAttribute('role', 'presentation');
				document.body.append(overlay);

				positioner = document.createElement('div');
				positioner.addEventListener('click', onRootClick);
				patchElement(positioner, tree);
				document.body.append(positioner);

				const dialogEl = positioner.querySelector<HTMLElement>(
					'[data-testid="opt-out-confirmation-root"]'
				);
				releaseDismiss = onDialogDismiss(document.documentElement, close);
				releaseScroll = setupScrollLock();
				if (dialogEl) {
					releaseTrap = setupFocusTrap(dialogEl, {
						initialFocus: 'first-tabbable',
					});
				}
			}
		};

		const unsubConfirmation = subscribeOptOutConfirmation(kernel, sync);
		const unsubKernel = kernel.subscribe(sync);
		sync();

		return {
			dispose() {
				disposed = true;
				clearTimeout(restoreTimer);
				unsubConfirmation();
				unsubKernel();
				teardownView();
				releaseHost();
			},
			sync,
		};
	};
