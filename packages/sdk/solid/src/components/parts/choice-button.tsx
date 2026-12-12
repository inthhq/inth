import type { AllConsentNames, PresentationAction } from '@inth/sdk/engine';
import type { ConsentComponentSlotKey } from '@inth/sdk/schema/config';
import { EARLY_TAP_OPT_OUT } from '@inth/sdk/surface-actions';
import styles from '@inth/sdk/ui/styles/components/button';
import type { ButtonMode, ButtonSize } from '@inth/sdk/ui/styles/primitives';
import { resolveActionAppearance } from '@inth/sdk/ui/theme';
import type { ConsentActionKey } from '@inth/sdk/ui/theme';
import { SAVE_CONTROL } from '@inth/sdk/ui/utils/envelope-surface';
import { EARLY_TAP_ACTIONS } from '@inth/sdk/ui/utils/surface-parts';
import type { JSX } from '@solidjs/web';
import { createMemo, omit } from 'solid-js';
import type { Component } from 'solid-js';

import {
	toSaveUISource,
	toSessionSource,
	useConsentTracking,
} from '../../context/consent-tracking-context';
import { useConsentSaveAction } from '../../draft-context';
import {
	useDismissNotice,
	useSessionSurface,
	useSetActiveUI,
} from '../../hooks';
import { useSlotProps } from '../../hooks/use-slot-props';
import { useTheme } from '../../hooks/use-theme';
import { applyRef, callHandler } from '../../primitives/dom-props';
import { useSessionRefs } from '../../session/element-refs';

/** What a {@link ChoiceButton} does when pressed. */
export type ChoiceButtonAction =
	| 'accept-consent'
	| 'reject-consent'
	| 'custom-consent'
	| 'open-consent-dialog'
	| 'set-consent'
	| 'dismiss-notice';

/** Props for {@link ChoiceButton}. */
export interface ChoiceButtonProps extends JSX.ButtonHTMLAttributes<HTMLButtonElement> {
	/** What a press does, unless `performDefaultAction` is `false`. */
	action: ChoiceButtonAction;
	/** The category `set-consent` grants. */
	category?: AllConsentNames;
	/** Close the dialog on a press that does not save. */
	closeConsentDialog?: boolean;
	/** Close the banner on a press that does not save. */
	closeConsentBanner?: boolean;
	/**
	 * Run `action` on a press. `false` leaves the press to `onClick`, as
	 * the session's footer buttons do.
	 *
	 * @defaultValue true
	 */
	performDefaultAction?: boolean;
	/**
	 * The banner replays a tap the early-tap script held on this button's
	 * `data-action` as that action of its session, so the script keeps taps
	 * on it even though the click does more than the stock action. Off, such
	 * a button opts out of the script.
	 */
	earlyTap?: boolean;
	/**
	 * Runs on focus and pointer entry, after the caller's or the
	 * `components.button.*` part's handler, so a surface can load what the
	 * button opens.
	 */
	onWarm?: () => void;
	/**
	 * The `components` part whose attributes the button takes. Defaults to
	 * `button.primary` or `button.secondary`, by its variant.
	 */
	slotKey?: ConsentComponentSlotKey;
	/** A class the surface adds beside the stock button class. */
	baseClass?: JSX.ClassValue;
	/** Drop the stock class and the `data-*` attributes it styles from. */
	noStyle?: boolean;
	/** The button's variant. Set, it wins over the theme's `consentActions`. */
	variant?: 'primary' | 'neutral';
	/** The button's mode. Set, it wins over the theme's `consentActions`. */
	mode?: ButtonMode;
	/** Written to `data-size`. Defaults to `small`. */
	size?: ButtonSize;
	/** The theme `consentActions` key, also rendered as `data-action`. */
	consentAction?: ConsentActionKey;
	/** Whether this is the primary action of its surface. */
	isPrimary?: boolean;
}

/** The envelope action each button action presses under a session. */
const SESSION_ACTIONS: Partial<Record<string, PresentationAction>> = {
	'accept-consent': 'accept',
	'custom-consent': 'save',
	'dismiss-notice': 'dismiss',
	'open-consent-dialog': 'customize',
	'reject-consent': 'reject',
};

const REPLAYED_ACTIONS = new Set(Object.values(EARLY_TAP_ACTIONS));

/**
 * The value `key` renders with after the button's prop spreads. As in JSX,
 * the last layer that has the key wins, even with `undefined`.
 */
const renderedProp = function renderedProp(
	key: string,
	layers: readonly object[]
): unknown {
	let value: unknown;
	for (const layer of layers) {
		if (key in layer) {
			value = (layer as Record<string, unknown>)[key];
		}
	}
	return value;
};

/**
 * A button of the consent prompt, dialog or widget, as React's
 * `ConsentButton` renders it. The theme's `consentActions` pick its
 * variant and mode, unless the button sets them, and a `components` part
 * styles it.
 *
 * Under a session, a button that performs its default action presses the
 * envelope control of that action, records the surface's `uiSource` and
 * joins the render check with `data-inth-control`. With
 * `performDefaultAction={false}` only `onClick` runs.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <ChoiceButton action="accept-consent" consentAction="accept" isPrimary>
 *   Accept all
 * </ChoiceButton>
 * ```
 */
export const ChoiceButton: Component<ChoiceButtonProps> = (props) => {
	const save = useConsentSaveAction();
	const tracking = useConsentTracking();
	const setActiveUI = useSetActiveUI();
	const dismissNotice = useDismissNotice();
	const surface = useSessionSurface();
	const theme = useTheme();
	const refs = useSessionRefs();

	const performs = () => props.performDefaultAction ?? true;
	const look = createMemo(() => {
		if (props.variant || props.mode) {
			return {
				mode: props.mode ?? ('stroke' as const),
				variant: props.variant ?? ('neutral' as const),
			};
		}
		// A button without an action has no key of its own, as `save` has none.
		return resolveActionAppearance(
			theme().theme,
			props.consentAction ?? 'save',
			props.isPrimary === true
		);
	});
	const noStyle = () => Boolean(theme().noStyle || props.noStyle);

	// A button that skips the default action handles its own click, also
	// under a session.
	const sessionAction = () =>
		surface() && (performs() || props.action === 'open-consent-dialog')
			? SESSION_ACTIONS[props.action]
			: undefined;
	const onBanner = () => tracking.uiSource === 'banner';
	const control = createMemo(() => {
		const action = sessionAction();
		const current = surface();
		if (!(action && current)) {
			return undefined;
		}
		const pressed = (onBanner() ? current.first : current.settings)?.controls[
			action
		];
		// Save commits the draft; it is no envelope control of its own.
		return pressed === SAVE_CONTROL ? undefined : pressed || undefined;
	});

	const bindControl = refs.bind(control);

	const slot = useSlotProps(
		() =>
			props.slotKey ??
			(look().variant === 'primary' ? 'button.primary' : 'button.secondary'),
		() => ({
			baseClass: [styles.button, props.baseClass],
			class: props.class,
			noStyle: noStyle(),
			style: props.style,
		})
	);
	const rest = omit(
		props,
		'action',
		'baseClass',
		'category',
		'class',
		'closeConsentBanner',
		'closeConsentDialog',
		'consentAction',
		'earlyTap',
		'isPrimary',
		'mode',
		'noStyle',
		'onClick',
		'onFocus',
		'onPointerEnter',
		'onWarm',
		'performDefaultAction',
		'ref',
		'size',
		'slotKey',
		'style',
		'variant'
	);

	/**
	 * Whether the early-tap script must leave this button's taps alone. The
	 * banner replays a held tap from `data-action` alone, so a button whose
	 * action does not match its `data-action`, that skips the default
	 * action, or whose click does more than the stock action opts out.
	 */
	const skipsEarlyTap = () => {
		const layers = [{ 'data-action': props.consentAction }, slot(), rest];
		const dataAction = renderedProp('data-action', layers);
		const type = renderedProp('type', layers);
		const ownsClick =
			props.onClick !== undefined || type === 'submit' || type === 'reset';
		const replays =
			props.earlyTap === true ||
			(!ownsClick &&
				(performs() || props.action === 'open-consent-dialog') &&
				EARLY_TAP_ACTIONS[props.action] === dataAction);
		return !replays && REPLAYED_ACTIONS.has(String(dataAction));
	};

	const runDefault = (): void => {
		const saves =
			props.action === 'accept-consent' ||
			props.action === 'reject-consent' ||
			props.action === 'custom-consent';
		if ((props.closeConsentBanner || props.closeConsentDialog) && !saves) {
			setActiveUI('none');
		}
		if (props.action === 'open-consent-dialog') {
			setActiveUI('dialog');
			return;
		}
		if (!performs()) {
			return;
		}
		const uiSource = toSaveUISource(tracking.uiSource);
		if (props.action === 'accept-consent') {
			void save('all', uiSource);
		} else if (props.action === 'reject-consent') {
			void save('none', uiSource);
		} else if (props.action === 'custom-consent') {
			void save(undefined, uiSource);
		} else if (props.action === 'dismiss-notice') {
			void dismissNotice();
		} else if (props.action === 'set-consent') {
			if (!props.category) {
				throw new Error('Category is required for set-consent action');
			}
			void save({ [props.category]: true }, uiSource);
		}
	};

	const warm: JSX.EventHandler<HTMLButtonElement, Event> = () => {
		props.onWarm?.();
	};

	return (
		<button
			data-inth-control={control()}
			data-variant={noStyle() ? undefined : look().variant}
			data-mode={noStyle() ? undefined : look().mode}
			data-size={noStyle() ? undefined : (props.size ?? 'small')}
			data-action={props.consentAction}
			type="button"
			{...slot()}
			ref={(node) => {
				bindControl(node);
				applyRef(props.ref, node);
			}}
			onClick={(event) => {
				callHandler(props.onClick, event);
				if (event.defaultPrevented) {
					return;
				}
				const current = surface();
				const action = sessionAction();
				if (current && action) {
					const base = onBanner()
						? (current.banner?.actions ?? current.actions)
						: current.actions;
					base
						.as(
							toSessionSource(
								tracking.uiSource,
								onBanner() ? 'banner' : 'dialog'
							)
						)
						.act(action, current.host);
					return;
				}
				runDefault();
			}}
			onFocus={(event) => {
				// The caller's handler, else the `components.button.*` part's.
				callHandler(
					props.onFocus ?? (slot().onFocus as typeof props.onFocus | undefined),
					event
				);
				warm(event);
			}}
			onPointerEnter={(event) => {
				callHandler(
					props.onPointerEnter ??
						(slot().onPointerEnter as typeof props.onPointerEnter | undefined),
					event
				);
				warm(event);
			}}
			{...rest}
			{...(skipsEarlyTap() ? { [EARLY_TAP_OPT_OUT]: 'off' } : {})}
		>
			{props.children}
		</button>
	);
};
