<script lang="ts">
	import type { AllConsentNames, PresentationAction } from '@inth/sdk/engine';
	import { EARLY_TAP_OPT_OUT } from '@inth/sdk/surface-actions';
	import buttonStyles from '@inth/sdk/ui/styles/components/button';
	import { resolveStyles, toStyleAttributeValue } from '@inth/sdk/ui/utils';
	import type { Snippet } from 'svelte';
	import { onMount } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	import { getConsentContext, getThemeContext } from '../context.svelte';
	import { holdIdleDialogWarming, warmDialog } from '../dialog-warming';
	import {
		getSessionSource,
		getSessionSurface,
		sessionControl,
	} from '../session-binding';

	/** The envelope action each button action presses under a contract-2 session. */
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
	} = $props();

	const consent = getConsentContext();
	const theme = getThemeContext();
	// Contract 2: the button presses its envelope control and is bound for
	// the render check. Outside the banner it acts on settings.
	const surface = getSessionSurface();
	const source = getSessionSource() ?? 'dialog';
	const sessionAction = $derived(surface ? SESSION_ACTIONS[action] : undefined);
	const control = $derived.by(() => {
		if (!(surface && sessionAction)) {
			return undefined;
		}
		const { state } = surface;
		const pressed = (source === 'banner' ? state.first : state.settings)
			?.controls[sessionAction];
		// Save commits the draft; it is no envelope control of its own.
		return pressed === 'save' ? undefined : pressed;
	});

	const noStyle = $derived(localNoStyle ?? theme.noStyle ?? false);

	// A button that opens the dialog loads the deferred dialog before the
	// click: in idle time while it is mounted, and on hover or focus.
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

	const variantClasses = $derived(noStyle ? '' : buttonStyles.button);

	const buttonStyle = $derived(
		resolveStyles(defaultThemeKey, theme.theme, { className, noStyle }, noStyle)
	);

	const handleClick = async function handleClick(
		e: MouseEvent & { currentTarget: EventTarget & HTMLButtonElement }
	) {
		onclick?.(e);
		if (e.defaultPrevented) {
			return;
		}
		if (surface && sessionAction) {
			surface.act(sessionAction, source);
			return;
		}
		const { state } = consent;
		// The surface closes as soon as the choice is recorded locally. A
		// failed request is reported through `onError` and stays queued for
		// replay; a stale draft keeps the dialog open for review. Either way
		// the click handler has nobody to rethrow the rejection to.
		const save = async (type: 'all' | 'necessary' | 'custom') => {
			try {
				await state.saveConsents(type);
			} catch {
				// See above.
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
			case 'open-consent-dialog':
				state.setActiveUI('dialog');
				return;
			case 'set-consent':
				if (category) {
					state.setSelectedConsent(category, true);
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
	type="button"
	class={[variantClasses, buttonStyle.className].filter(Boolean).join(' ')}
	data-variant={noStyle ? undefined : variant}
	data-mode={noStyle ? undefined : mode}
	data-size={noStyle ? undefined : size}
	style={toStyleAttributeValue(buttonStyle.style)}
	data-inth-control={control}
	{...surface ? { [EARLY_TAP_OPT_OUT]: 'off' } : undefined}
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
