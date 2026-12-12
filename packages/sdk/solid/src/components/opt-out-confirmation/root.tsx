import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
import {
	claimOptOutConfirmationHost,
	closeOptOutConfirmation,
	takeOptOutConfirmationOpener,
} from '@inth/sdk/surface-actions';
import { onDialogDismiss } from '@inth/sdk/ui/primitives/dialog';
import styles from '@inth/sdk/ui/styles/components/opt-out-confirmation';
import {
	resolveOptOutConfirmationOpen,
	restoreOptOutConfirmationOpener,
} from '@inth/sdk/ui/utils';
import { Portal } from '@solidjs/web';
import type { JSX } from '@solidjs/web';
import {
	children,
	createEffect,
	createMemo,
	createSignal,
	omit,
	onSettled,
	Show,
} from 'solid-js';
import type { Component } from 'solid-js';

import { useKernel } from '../../context';
import { LocalThemeContext } from '../../context/theme-context';
import type { ThemeContextValue } from '../../context/theme-context';
import { useActiveUI, useModel, useOptOutState } from '../../hooks';
import { useOptOutConfirmationOpen } from '../../hooks/use-opt-out-confirmation';
import { useScrollLock } from '../../hooks/use-scroll-lock';
import { useSlotProps } from '../../hooks/use-slot-props';
import { useTextDirection } from '../../hooks/use-text-direction';
import { useTheme } from '../../hooks/use-theme';
import { useTranslationLanguage } from '../../hooks/use-translation-language';
import { createFocusTrap } from '../../primitives/create-focus-trap';
import { applyRef } from '../../primitives/dom-props';
import { SurfaceStyles } from '../prompt/surface-styles';
import { WIDGET_SHEETS } from '../widget-sheets';
import { OptOutConfirmationCloseContext } from './close-context';
import { OptOutConfirmationOverlay } from './overlay';

/** Props for {@link OptOutConfirmationRoot}. */
export interface OptOutConfirmationRootProps extends JSX.HTMLAttributes<HTMLDivElement> {
	children?: JSX.Element;
	/** Whether it shows. Defaults to the opt-out confirmation state. */
	open?: boolean;
	/**
	 * Called once when the confirmation asks to close: Done, Escape or the
	 * preferences link.
	 */
	onClose?: () => void;
	/** Drop the stock classes. Defaults to the provider's `noStyle`. */
	noStyle?: boolean;
	/** Turn the entrance animation off. Defaults to the provider's. */
	disableAnimation?: boolean;
	/** Lock page scroll while open. Defaults to `true`. */
	scrollLock?: boolean;
	/** Keep Tab focus inside while open. Defaults to `true`. */
	trapFocus?: boolean;
	/** A custom backdrop element, or `false` for none. */
	overlay?: JSX.Element | false;
	/**
	 * Marks a confirmation another surface embeds, so it does not claim the
	 * standalone host.
	 *
	 * @internal
	 */
	embedded?: boolean;
}

/**
 * The opt-out confirmation's dialog: it renders its children at the end of
 * `document.body` while the confirmation is open, with a backdrop, a focus
 * trap and a scroll lock. Escape closes it, and focus returns to the
 * control that opened it. It takes the `opt-out-confirmation.root` part.
 * It renders in the browser only.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <OptOutConfirmation.Root>
 *   <OptOutConfirmation.Card>
 *     <OptOutConfirmation.Title />
 *     <OptOutConfirmation.DoneButton />
 *   </OptOutConfirmation.Card>
 * </OptOutConfirmation.Root>
 * ```
 */
export const OptOutConfirmationRoot: Component<OptOutConfirmationRootProps> = (
	props
) => {
	const kernel = useKernel();
	const theme = useTheme();
	const activeUI = useActiveUI();
	const model = useModel();
	const optOutState = useOptOutState();
	const confirmationOpen = useOptOutConfirmationOpen();
	const language = useTranslationLanguage();
	const textDirection = useTextDirection(language);

	const options = createMemo(() => ({
		disableAnimation:
			props.disableAnimation ?? theme().disableAnimation ?? false,
		noStyle: props.noStyle ?? theme().noStyle ?? false,
		scrollLock: props.scrollLock ?? theme().scrollLock ?? true,
		trapFocus: props.trapFocus ?? theme().trapFocus ?? true,
	}));

	const [mounted, setMounted] = createSignal(false);
	onSettled(() => {
		setMounted(true);
	});

	// A standalone confirmation claims the host, so a banner or dialog never
	// adopts the confirmation this one shows.
	createEffect(
		() => props.embedded === true,
		(embedded) =>
			embedded
				? undefined
				: claimOptOutConfirmationHost(kernel, Symbol('OptOutConfirmation'))
	);

	const isOpen = createMemo(() =>
		resolveOptOutConfirmationOpen({
			activeUI: activeUI(),
			confirmationOpen: confirmationOpen(),
			honored: optOutState().honored,
			isIab: model() === 'iab',
			openProp: props.open,
		})
	);

	// The entrance animation starts on the frame after the dialog opens.
	const [isVisible, setIsVisible] = createSignal(false);
	let opener: HTMLElement | null = null;
	createEffect(
		() => ({
			disableAnimation: options().disableAnimation,
			duration: theme().theme?.motion?.duration?.normal,
			open: isOpen(),
		}),
		({ disableAnimation, duration, open }) => {
			if (open) {
				const captured = takeOptOutConfirmationOpener(kernel);
				if (captured) {
					opener = captured;
				}
				const frame = requestAnimationFrame(() => setIsVisible(true));
				return () => cancelAnimationFrame(frame);
			}
			const previous = opener;
			opener = null;
			const restoreTimer = previous
				? restoreOptOutConfirmationOpener(kernel, previous)
				: undefined;
			if (disableAnimation) {
				const frame = requestAnimationFrame(() => setIsVisible(false));
				return () => {
					cancelAnimationFrame(frame);
					clearTimeout(restoreTimer);
				};
			}
			const timer = setTimeout(
				() => setIsVisible(false),
				Number.parseInt((duration || '200ms').replace('ms', ''), 10)
			);
			return () => {
				clearTimeout(timer);
				clearTimeout(restoreTimer);
			};
		}
	);

	const handleClose = (): void => {
		closeOptOutConfirmation(kernel);
		props.onClose?.();
	};

	let content: HTMLDivElement | undefined;
	// The dialog renders once the component has mounted, so a confirmation
	// that is open from the start traps focus from then, not from `isOpen`.
	createFocusTrap(
		() => content,
		() => mounted() && isOpen() && options().trapFocus,
		{ initialFocus: 'first-tabbable' }
	);
	createEffect(isOpen, (open) =>
		open ? onDialogDismiss(document.documentElement, handleClose) : undefined
	);
	useScrollLock(() => isOpen() && options().scrollLock);

	const animates = () => !options().disableAnimation;
	const container = useSlotProps(
		() => 'opt-out-confirmation.root',
		() => ({
			baseClass: [
				styles.container,
				{
					[styles.contentVisible ?? '']: animates() && isVisible(),
					[styles.contentHidden ?? '']: animates() && !isVisible(),
				},
			],
			class: props.class,
			noStyle: options().noStyle,
			style: props.style,
		})
	);
	const localTheme = (): ThemeContextValue => ({
		...options(),
		theme: theme().theme,
	});
	const ownOverlay = children(() =>
		props.overlay === false ? undefined : props.overlay
	);
	const rest = omit(
		props,
		'children',
		'class',
		'disableAnimation',
		'embedded',
		'noStyle',
		'onClose',
		'open',
		'overlay',
		'ref',
		'scrollLock',
		'style',
		'trapFocus'
	);

	return (
		<Show when={mounted()}>
			<Portal mount={document.body}>
				<LocalThemeContext value={localTheme}>
					<Show when={isOpen()}>
						<SurfaceStyles
							sheets={WIDGET_SHEETS}
							noStyle={options().noStyle}
						/>
						<Show when={props.overlay !== false}>
							{ownOverlay() ?? <OptOutConfirmationOverlay open={isOpen()} />}
						</Show>
						<div
							class={
								options().noStyle
									? undefined
									: [
											styles.root,
											{
												[styles.dialogVisible ?? '']: animates() && isVisible(),
												[styles.dialogHidden ?? '']: animates() && !isVisible(),
											},
										]
							}
							data-disable-animation={
								options().disableAnimation ? '' : undefined
							}
							data-state="open"
							dir={textDirection()}
						>
							<div
								{...container()}
								{...rest}
								ref={(node) => {
									content = node;
									applyRef(props.ref, node);
								}}
								aria-describedby="opt-out-confirmation-description"
								aria-labelledby="opt-out-confirmation-title"
								aria-modal="true"
								data-state="open"
								data-testid="opt-out-confirmation-root"
								{...{ [SURFACE_ROOT_ATTRIBUTE]: 'dialog' }}
								dir={textDirection()}
								lang={language()}
								// oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- `div[role="dialog"]` is the element React renders here, and the frameworks' DOM is compared tag for tag.
								role="dialog"
								tabindex={-1}
							>
								<OptOutConfirmationCloseContext value={handleClose}>
									{props.children}
								</OptOutConfirmationCloseContext>
							</div>
						</div>
					</Show>
				</LocalThemeContext>
			</Portal>
		</Show>
	);
};
