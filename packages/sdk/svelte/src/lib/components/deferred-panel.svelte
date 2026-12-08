<script
	lang="ts"
	module
>
	import { importChunk } from '@inth/sdk/runtime/import-chunk';
	import { findFocusRestoreEquivalent } from '@inth/sdk/ui/utils/dom';

	import type DialogComponent from './dialog/dialog.svelte';
	import type ConsentBannerTriggerComponent from './panel-trigger.svelte';

	let pending: Promise<typeof DialogComponent> | null = null;
	let pendingTrigger: Promise<typeof ConsentBannerTriggerComponent> | null =
		null;

	/**
	 * The "Your Privacy Choices" dialog, in a chunk of its own with its
	 * stylesheet. One import shared by every `ConsentDialog` on the page.
	 */
	const loadDialog = function loadDialog(): Promise<typeof DialogComponent> {
		pending ??= (async () => {
			try {
				return await importChunk(
					() => import('./dialog/dialog.svelte'),
					(module) =>
						typeof module.default === 'function' ? module.default : undefined
				);
			} catch (error) {
				pending = null;
				throw error;
			}
		})();
		return pending;
	};

	const loadTrigger = function loadTrigger(): Promise<
		typeof ConsentBannerTriggerComponent
	> {
		pendingTrigger ??= (async () => {
			try {
				return await importChunk(
					() => import('./panel-trigger.svelte'),
					(module) =>
						typeof module.default === 'function' ? module.default : undefined
				);
			} catch (error) {
				pendingTrigger = null;
				throw error;
			}
		})();
		return pendingTrigger;
	};
</script>

<script lang="ts">
	/**
	 * `ConsentDialog`: the preference dialog, loaded on first use.
	 */
	import type { ActiveUI } from '@inth/sdk/engine';
	import { showConsentSurface } from '@inth/sdk/surface-actions';
	import { deepActiveElement } from '@inth/sdk/ui/primitives/surface';
	import { onMount, untrack } from 'svelte';

	import {
		getConsentContext,
		isSessionIAB,
	} from '../get-consent-context.svelte';
	import { getThemeContext } from '../get-theme-context';
	import { holdIdleDialogWarming, registerDialogWarmer } from '../warm-dialog';
	import type {
		ConsentDialogProps,
		ConsentBannerTriggerProps,
	} from './dialog/panel-props.model';

	const props: ConsentDialogProps = $props();

	const consent = getConsentContext();
	let Dialog = $state<typeof DialogComponent | null>(null);

	let surfaceBeforeDialog: ActiveUI = 'none';
	let opener = $state.raw<HTMLElement | null>(null);
	$effect.pre(() => {
		const ui = consent.state.activeUI;
		if (ui !== 'dialog') {
			surfaceBeforeDialog = ui;
			return;
		}
		const active = deepActiveElement(document);
		opener =
			active instanceof HTMLElement && active !== document.body ? active : null;
	});

	$effect(() => {
		if (consent.state.activeUI === 'dialog' || !opener) {
			return;
		}
		const previous = opener;
		opener = null;
		const timer = setTimeout(() => {
			const active = document.activeElement;
			if (
				active &&
				active !== document.body &&
				active !== document.documentElement
			) {
				return;
			}
			findFocusRestoreEquivalent(previous)?.focus({ preventScroll: true });
		}, 0);
		return () => clearTimeout(timer);
	});

	let openRequested = false;
	let claimed = false;
	$effect.pre(() => {
		if (props.open !== true) {
			openRequested = false;
			return;
		}
		if (
			openRequested ||
			!consent.state.hasConsentUI ||
			isSessionIAB(consent.snapshot)
		) {
			return;
		}
		openRequested = true;
		claimed = true;
		const { kernel } = consent;
		untrack(() => {
			if (kernel.getSnapshot().activeUI !== 'dialog') {
				showConsentSurface(kernel, 'dialog');
			}
		});
	});

	$effect.pre(() => {
		if (props.open !== false) {
			return;
		}
		const wasClaimed = claimed;
		claimed = false;
		if (!wasClaimed) {
			return;
		}
		const { kernel } = consent;
		untrack(() => {
			if (!Dialog && kernel.getSnapshot().activeUI === 'dialog') {
				showConsentSurface(kernel, 'none');
			}
		});
	});

	const load = async function load() {
		if (Dialog) {
			return;
		}
		try {
			Dialog = await loadDialog();
		} catch {
			if (
				(props.open === undefined || openRequested) &&
				consent.state.activeUI === 'dialog'
			) {
				consent.state.setActiveUI(surfaceBeforeDialog);
			}
		}
	};

	onMount(() =>
		registerDialogWarmer(() => {
			void load();
		})
	);

	const theme = getThemeContext();
	$effect(() => {
		if (consent.state.activeUI === 'banner') {
			return holdIdleDialogWarming(theme.preloadDialog);
		}
	});

	const needed = $derived(props.open ?? consent.state.activeUI === 'dialog');

	$effect(() => {
		if (needed) {
			void load();
		}
	});

	const triggerProps = $derived.by((): ConsentBannerTriggerProps | null => {
		if (props.showTrigger === true) {
			return {};
		}
		return props.showTrigger ? props.showTrigger : null;
	});
	let Trigger = $state<typeof ConsentBannerTriggerComponent | null>(null);
	const pendingFocusCleanup: { current: (() => void) | null } = {
		current: null,
	};
	$effect(() => () => {
		pendingFocusCleanup.current?.();
		pendingFocusCleanup.current = null;
	});
	$effect(() => {
		if (!triggerProps || Trigger) {
			return;
		}
		void (async () => {
			try {
				Trigger = await loadTrigger();
			} catch {
				// The next render that wants it retries.
			}
		})();
	});
</script>

{#if Trigger && triggerProps}
	<Trigger {...triggerProps} />
{/if}
{#if Dialog && (props.open === true || consent.state.activeUI === 'dialog')}
	<Dialog
		open={props.open}
		noStyle={props.noStyle}
		disableAnimation={props.disableAnimation}
		legalLinks={props.legalLinks}
		focusCleanupRef={pendingFocusCleanup}
		initialOpener={opener}
	/>
{/if}
