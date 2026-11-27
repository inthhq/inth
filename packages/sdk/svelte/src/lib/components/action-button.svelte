<script lang="ts">
	import type { AllConsentNames, PresentationAction } from '@inth/sdk/engine';
	import buttonStyles from '@inth/sdk/ui/styles/components/button';
	import type { AllThemeKeys } from '@inth/sdk/ui/theme';
	import { resolveStyles, toStyleAttributeValue } from '@inth/sdk/ui/utils';
	import type { Snippet } from 'svelte';
	import { onMount } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	import { getConsentContext } from '../get-consent-context.svelte';
	import { getThemeContext } from '../get-theme-context';
	import {
		getSessionSource,
		getSessionSurface,
		sessionControl,
	} from '../session-binding';
	import { holdIdleDialogWarming, warmDialog } from '../warm-dialog';

	/** The envelope action each button action presses on the policies session. */
	const SESSION_ACTIONS: Partial<Record<string, PresentationAction>> = {
		'accept-consent': 'accept',
		'custom-consent': 'save',
		'dismiss-notice': 'dismiss',
		'open-consent-dialog': 'customize',
		'reject-consent': 'reject',
	};

	let {
		action,
		variant = 'neutral',
		mode = 'stroke',
		size = 'small',
		children,
		onclick,
		onfocus,
		onpointerenter,
		closeConsentBanner = false,
		closeConsentDialog = false,
		category,
		noStyle: localNoStyle,
		class: className,
		themeKey,
		baseClassName,
		performDefaultAction = true,
		ref = $bindable(null),
		onref,
		envelopeControl,
		...restProps
	}: Omit<HTMLButtonAttributes, 'class'> & {
		action:
			| 'accept-consent'
			| 'reject-consent'
			| 'custom-consent'
			| 'dismiss-notice'
			| 'open-consent-dialog'
			| 'set-consent';
		variant?: 'primary' | 'neutral';
		mode?: 'filled' | 'stroke' | 'lighter' | 'ghost';
		size?: 'medium' | 'small' | 'xsmall' | 'xxsmall';
		children?: Snippet;
		closeConsentBanner?: boolean;
		closeConsentDialog?: boolean;
		category?: AllConsentNames;
		noStyle?: boolean;
		class?: string;
		themeKey?: AllThemeKeys;
		baseClassName?: string;
		performDefaultAction?: boolean;
		ref?: HTMLButtonElement | null;
		onref?: (element: HTMLButtonElement | null) => void;
		/**
		 * The envelope control this button stands for, when a surface handles
		 * the click itself. The button is bound to it for the render check.
		 */
		envelopeControl?: string;
	} = $props();

	$effect(() => {
		if (!onref) {
			return;
		}
		const element = ref;
		onref(element);
		return () => onref(null);
	});

	const consent = getConsentContext();
	const theme = getThemeContext();
	const surface = getSessionSurface();
	const source = getSessionSource() ?? 'dialog';
	const sessionAction = $derived(surface ? SESSION_ACTIONS[action] : undefined);
	const control = $derived.by(() => {
		if (surface && envelopeControl !== undefined) {
			return envelopeControl;
		}
		if (!(surface && sessionAction) || !performDefaultAction) {
			return undefined;
		}
		const { state } = surface;
		const pressed = (
			source === 'banner' ? state.banner?.footer : state.settings
		)?.controls[sessionAction];
		return pressed === 'save' ? undefined : pressed;
	});

	const noStyle = $derived(localNoStyle ?? theme.noStyle ?? false);

	onMount(() =>
		action === 'open-consent-dialog'
			? holdIdleDialogWarming(theme.preloadDialog)
			: undefined
	);

	const handleFocus = function handleFocus(
		e: FocusEvent & { currentTarget: EventTarget & HTMLButtonElement }
	) {
		if (action === 'open-consent-dialog') {
			warmDialog();
		}
		onfocus?.(e);
	};

	const handlePointerEnter = function handlePointerEnter(
		e: PointerEvent & { currentTarget: EventTarget & HTMLButtonElement }
	) {
		if (action === 'open-consent-dialog') {
			warmDialog();
		}
		onpointerenter?.(e);
	};

	const defaultThemeKey = $derived(
		variant === 'primary'
			? ('buttonPrimary' as const)
			: ('buttonSecondary' as const)
	);

	const variantClasses = $derived(
		noStyle
			? ''
			: [buttonStyles.button, baseClassName].filter(Boolean).join(' ')
	);

	const buttonStyle = $derived(
		resolveStyles(
			themeKey ?? defaultThemeKey,
			theme.theme,
			{ className, noStyle },
			noStyle
		)
	);

	const handleClick = async function handleClick(
		e: MouseEvent & { currentTarget: EventTarget & HTMLButtonElement }
	) {
		onclick?.(e);
		if (e.defaultPrevented || !performDefaultAction) {
			return;
		}
		if (action === 'open-consent-dialog') {
			if (surface) {
				surface.openSettings();
			} else {
				consent.state.setActiveUI('dialog');
			}
			return;
		}
		if (surface?.state.envelope && sessionAction) {
			surface.actions(source).act(sessionAction, surface.host);
			return;
		}
		const { state } = consent;
		const save = async (type: 'all' | 'necessary' | 'custom') => {
			try {
				await state.saveConsents(type);
			} catch {
				// Reported via command:error / onError.
			}
		};
		switch (action) {
			case 'accept-consent':
				await save('all');
				return;
			case 'reject-consent':
				await save('necessary');
				return;
			case 'custom-consent':
				await save('custom');
				return;
			case 'dismiss-notice':
				await state.dismissNotice();
				break;
			case 'set-consent':
				if (category && surface) {
					surface.actions(source).toggle(`purpose:${category}`, true);
				}
				return;
			default:
				return;
		}
		if (closeConsentBanner || closeConsentDialog) {
			state.setActiveUI('none');
		}
	};
</script>

<button
	bind:this={ref}
	type="button"
	class={[variantClasses, buttonStyle.className].filter(Boolean).join(' ')}
	data-variant={noStyle ? undefined : variant}
	data-mode={noStyle ? undefined : mode}
	data-size={noStyle ? undefined : size}
	style={toStyleAttributeValue(buttonStyle.style)}
	data-inth-control={control}
	{...restProps}
	use:sessionControl={{ control, surface }}
	onclick={handleClick}
	onfocus={handleFocus}
	onpointerenter={handlePointerEnter}
>
	{#if children}
		{@render children()}
	{/if}
</button>
