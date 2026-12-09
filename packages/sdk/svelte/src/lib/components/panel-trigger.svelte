<script lang="ts">
	import type {
		ConsentBannerTriggerIcon,
		ConsentBannerTriggerVisibility,
	} from '@inth/sdk/schema/config';
	import { resolveTriggerLabels } from '@inth/sdk/surface-state';
	import styles from '@inth/sdk/ui/styles/components/consent-banner-trigger';
	import {
		createInitialDragState,
		createTriggerDrag,
		getPersistedPosition,
		isTriggerVisible,
		nextToolbarItem,
		onSnapEnd,
		resolveBrandMark,
		resolveStyles,
		toStyleAttributeValue,
		toolbarOrder,
	} from '@inth/sdk/ui/utils';
	import type {
		CornerPosition,
		DragState,
		TriggerToolbarItem,
	} from '@inth/sdk/ui/utils';
	import {
		claimDevToolsLauncher,
		EMPTY_DEVTOOLS_LAUNCHER_SNAPSHOT,
		followDevToolsDock,
		getDevToolsLauncherSnapshot,
		subscribeDevToolsLauncher,
	} from '@inth/sdk/ui/utils/devtools-launcher';
	import type {
		DevToolsLauncherSnapshot,
		DevToolsLauncherTarget,
	} from '@inth/sdk/ui/utils/devtools-launcher';
	import { onMount, untrack } from 'svelte';

	import { portal } from '../actions/portal';
	import { getConsentContext } from '../get-consent-context.svelte';
	import { getThemeContext } from '../get-theme-context';
	import { getSessionSurface } from '../session-binding';
	import { TRIGGER_SHEETS } from '../surface-styles';
	import { holdIdleDialogWarming, warmDialog } from '../warm-dialog';
	import { useOptOutConfirmationState } from './confirmation/use-opt-out-confirmation-state.svelte';
	import DevToolsIcon from './icons/dev-tools-icon.svelte';
	import TriggerIcon from './icons/trigger-icon.svelte';
	import SurfaceStyles from './surface-styles.svelte';

	let {
		icon = 'privacy-choices' as ConsentBannerTriggerIcon,
		defaultPosition = 'bottom-right' as CornerPosition,
		persistPosition = true,
		showWhen = 'always' as ConsentBannerTriggerVisibility,
		size = 'md' as 'sm' | 'md' | 'lg',
		noStyle = false,
		class: className,
		onclick,
		onPositionChange,
	}: {
		/**
		 * The icon in the button: the choicemark (`privacy-choices`) by
		 * default, or `branding`, `fingerprint` or `settings`.
		 */
		icon?: ConsentBannerTriggerIcon;
		defaultPosition?: CornerPosition;
		persistPosition?: boolean;
		/** `always`, `after-consent` (once no prompt is owed) or `never`. */
		showWhen?: ConsentBannerTriggerVisibility;
		size?: 'sm' | 'md' | 'lg';
		noStyle?: boolean;
		class?: string;
		onclick?: (e: MouseEvent) => void;
		onPositionChange?: (position: CornerPosition) => void;
	} = $props();

	const consent = getConsentContext();
	const theme = getThemeContext();
	const session = getSessionSurface();
	const confirmation = useOptOutConfirmationState(() => consent.kernel);

	let corner: CornerPosition = $state(untrack(() => defaultPosition));

	let dragState: DragState = $state(createInitialDragState());
	let isSnapping = $state(false);

	onMount(() => {
		if (persistPosition) {
			const persisted = getPersistedPosition();
			if (persisted) {
				corner = persisted;
			}
		}
	});

	const brandMark = $derived(resolveBrandMark(consent.state.branding));
	const visible = $derived(
		isTriggerVisible({
			dialogOpen: consent.snapshot.activeUI === 'dialog' || confirmation.open,
			hasConsentPreferences: consent.state.hasConsentPreferences,
			promptOwed:
				session?.state.banner !== null ||
				consent.snapshot.firstLayer !== 'none',
			showWhen,
		})
	);
	const labels = $derived.by(() => {
		const stock = resolveTriggerLabels(consent.state.copy);
		if (!session) {
			return stock;
		}
		const pack = session.state.slots['trigger.label'];
		return pack ? { ...stock, label: pack, toolbarLabel: pack } : stock;
	});
	const preferencesLabel = $derived(labels.label);

	$effect(() => {
		if (visible) {
			return holdIdleDialogWarming(theme.preloadDialog);
		}
	});

	const launcherClaim = Symbol('ConsentBannerTrigger');
	let launcher: DevToolsLauncherSnapshot = $state.raw(
		EMPTY_DEVTOOLS_LAUNCHER_SNAPSHOT
	);

	$effect(() => {
		const { kernel } = consent;
		const read = () => {
			launcher = getDevToolsLauncherSnapshot(kernel);
		};
		read();
		return subscribeDevToolsLauncher(kernel, read);
	});

	const showToolbar = $derived(visible && launcher.instance !== null);

	$effect(() => {
		if (showToolbar) {
			return claimDevToolsLauncher(consent.kernel, launcherClaim);
		}
	});

	const devTools: DevToolsLauncherTarget | null = $derived(
		launcher.owner === launcherClaim ? launcher.instance : null
	);
	const isDragging = $derived(dragState.isDragging);
	let toolbarElement: HTMLDivElement | undefined = $state();
	let buttonElement: HTMLButtonElement | undefined = $state();

	$effect(() => {
		const target = devTools;
		const element = toolbarElement;
		if (!target || !element || isDragging) {
			return;
		}
		return followDevToolsDock(element, corner, (placement) =>
			target.dock(placement)
		);
	});

	const toolbarItems: readonly TriggerToolbarItem[] = $derived(
		devTools ? toolbarOrder(corner) : ['preferences']
	);
	let focusedItem: TriggerToolbarItem | undefined = $state();
	const tabStopItem = $derived(
		focusedItem && toolbarItems.includes(focusedItem)
			? focusedItem
			: toolbarItems[0]
	);

	const cornerClassMap: Record<CornerPosition, string> = {
		'bottom-left': styles.bottomLeft || '',
		'bottom-right': styles.bottomRight || '',
		'top-left': styles.topLeft || '',
		'top-right': styles.topRight || '',
	};

	const sizeClassMap: Record<string, string> = {
		lg: styles.lg || '',
		md: styles.md || '',
		sm: styles.sm || '',
	};

	const positionClass = $derived(cornerClassMap[corner] || '');

	const dragStyle = $derived(
		dragState.isDragging
			? `transform: translate(${dragState.currentX - dragState.startX}px, ${dragState.currentY - dragState.startY}px); transition: none;`
			: 'transform: none;'
	);

	const drag = createTriggerDrag({
		corner: () => corner,
		onCorner: (next) => {
			isSnapping = true;
			corner = next;
			onPositionChange?.(next);
		},
		onDrag: (next) => {
			dragState = next;
		},
		persist: () => persistPosition,
	});

	const handlePointerDown = function handlePointerDown(e: PointerEvent) {
		if (e.button === 0) {
			isSnapping = false;
		}
		drag.pointerDown(e);
	};

	const handleDevToolsClick = function handleDevToolsClick(e: MouseEvent) {
		if (drag.endsDrag(e)) {
			return;
		}
		devTools?.toggle();
	};

	$effect(() => {
		const element = showToolbar ? toolbarElement : buttonElement;
		if (!(isSnapping && element)) {
			return;
		}
		return onSnapEnd(element, () => {
			isSnapping = false;
		});
	});

	const handleToolbarKeyDown = function handleToolbarKeyDown(e: KeyboardEvent) {
		const next = nextToolbarItem(toolbarItems, tabStopItem, e.key);
		if (!next) {
			return;
		}
		e.preventDefault();
		focusedItem = next;
		toolbarElement
			?.querySelector<HTMLElement>(`[data-inth-trigger-item="${next}"]`)
			?.focus();
	};

	const handleClick = function handleClick(e: MouseEvent) {
		if (drag.endsDrag(e)) {
			return;
		}
		onclick?.(e);
		if (!e.defaultPrevented) {
			consent.state.setActiveUI('dialog');
		}
	};

	const triggerStyle = $derived(
		resolveStyles(
			'consentBannerTrigger',
			theme.theme,
			{
				baseClassName: [
					styles.trigger,
					positionClass,
					sizeClassMap[size],
					dragState.isDragging && styles.dragging,
					isSnapping && styles.snapping,
				],
				className,
				noStyle,
			},
			noStyle
		)
	);
	const iconStyle = $derived(
		resolveStyles(
			'consentBannerTriggerIcon',
			theme.theme,
			{ baseClassName: styles.icon, noStyle },
			noStyle
		)
	);
	const toolbarStyle = $derived(
		resolveStyles(
			'consentBannerTriggerToolbar',
			theme.theme,
			{
				baseClassName: [
					styles.toolbar,
					positionClass,
					dragState.isDragging && styles.dragging,
					isSnapping && styles.snapping,
				],
				noStyle,
			},
			noStyle
		)
	);
	const preferencesItemStyle = $derived(
		resolveStyles(
			'consentBannerTriggerToolbarItem',
			theme.theme,
			{
				baseClassName: [styles.toolbarItem, sizeClassMap[size]],
				className,
				noStyle,
			},
			noStyle
		)
	);
	const devToolsItemStyle = $derived(
		resolveStyles(
			'consentBannerTriggerToolbarItem',
			theme.theme,
			{ baseClassName: [styles.toolbarItem, sizeClassMap[size]], noStyle },
			noStyle
		)
	);
	const toolbarIconStyle = $derived(
		resolveStyles(
			'consentBannerTriggerToolbarIcon',
			theme.theme,
			{ baseClassName: styles.toolbarIcon, noStyle },
			noStyle
		)
	);
	const toolbarAttributeStyle = $derived(
		[toStyleAttributeValue(toolbarStyle.style), dragStyle]
			.filter(Boolean)
			.join(';') || undefined
	);
	const buttonStyle = $derived(
		[toStyleAttributeValue(triggerStyle.style), dragStyle]
			.filter(Boolean)
			.join(';') || undefined
	);
</script>

{#snippet triggerIcon()}
	<TriggerIcon
		{icon}
		mark={brandMark}
	/>
{/snippet}

{#if visible}
	<div use:portal>
		<SurfaceStyles sheets={TRIGGER_SHEETS} />
		{#if showToolbar}
			<div
				bind:this={toolbarElement}
				class={toolbarStyle.className || ''}
				style={toolbarAttributeStyle}
				role="toolbar"
				tabindex="-1"
				dir="ltr"
				aria-label={labels.toolbarLabel}
				aria-orientation="horizontal"
				data-corner={corner}
				data-inth-trigger-toolbar="true"
				data-inth-trigger="true"
				data-disable-animation={theme.disableAnimation ? '' : undefined}
				data-dragging={isDragging || undefined}
				data-snapping={isSnapping || undefined}
				onkeydown={handleToolbarKeyDown}
				onpointerdown={handlePointerDown}
				onpointermove={drag.pointerMove}
				onpointerup={drag.pointerUp}
				onpointercancel={drag.pointerCancel}
			>
				{#each toolbarItems as item (item)}
					{#if item === 'devtools'}
						<button
							type="button"
							class={devToolsItemStyle.className || ''}
							style={toStyleAttributeValue(devToolsItemStyle.style)}
							tabindex={tabStopItem === item ? 0 : -1}
							aria-label={labels.devToolsLabel}
							aria-expanded={launcher.isOpen}
							data-inth-trigger-action="devtools"
							data-inth-trigger-item="devtools"
							onclick={handleDevToolsClick}
							onfocus={() => (focusedItem = item)}
						>
							<span
								class={toolbarIconStyle.className || ''}
								style={toStyleAttributeValue(toolbarIconStyle.style)}
								aria-hidden="true"
							>
								<span
									class={iconStyle.className || ''}
									style={toStyleAttributeValue(iconStyle.style)}
								>
									<DevToolsIcon />
								</span>
							</span>
						</button>
					{:else}
						<button
							type="button"
							class={preferencesItemStyle.className || ''}
							style={toStyleAttributeValue(preferencesItemStyle.style)}
							tabindex={tabStopItem === item ? 0 : -1}
							aria-label={preferencesLabel}
							data-inth-trigger-action="preferences"
							data-inth-trigger-item="preferences"
							onclick={handleClick}
							onpointerenter={warmDialog}
							onfocus={() => {
								focusedItem = item;
								warmDialog();
							}}
							data-testid="consent-dialog-trigger"
						>
							<span
								class={toolbarIconStyle.className || ''}
								style={toStyleAttributeValue(toolbarIconStyle.style)}
								aria-hidden="true"
							>
								<span
									class={iconStyle.className || ''}
									style={toStyleAttributeValue(iconStyle.style)}
								>
									{@render triggerIcon()}
								</span>
							</span>
						</button>
					{/if}
				{/each}
			</div>
		{:else}
			<button
				bind:this={buttonElement}
				type="button"
				class={triggerStyle.className || ''}
				style={buttonStyle}
				data-inth-trigger="true"
				data-disable-animation={theme.disableAnimation ? '' : undefined}
				aria-label={preferencesLabel}
				onclick={handleClick}
				onpointerdown={handlePointerDown}
				onpointermove={drag.pointerMove}
				onpointerup={drag.pointerUp}
				onpointercancel={drag.pointerCancel}
				onpointerenter={warmDialog}
				onfocus={warmDialog}
				data-testid="consent-dialog-trigger"
			>
				<span
					class={iconStyle.className || ''}
					style={toStyleAttributeValue(iconStyle.style)}
					aria-hidden="true"
				>
					{@render triggerIcon()}
				</span>
			</button>
		{/if}
	</div>
{/if}
