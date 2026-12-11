<script
	lang="ts"
	module
>
	/** The "Saved" cue stays this long, on a timer, not an animation (MOT-03). */
	const CUE_MS = 1700;
	/** A closing sheet animates out this long, inert (NEST-03). */
	const SHEET_EXIT_MS = 160;
	const VENDOR_SHEET_PREFIX = 'vendors:';
	/** How many frames to wait for a returning banner, which may still be loading. */
	const BANNER_RETURN_FRAMES = 60;
	/** Where focus goes when the dialog's opener is gone (FOC-03). */
	const RETURN_TARGETS = [
		'[data-testid="privacy-choices-link"]',
		'[data-testid="consent-dialog-trigger"]',
	];

	/** Focus the banner card once it renders again. */
	const focusReturningBanner = function focusReturningBanner(): () => void {
		let frame = 0;
		let frames = 0;
		const attempt = () => {
			frame = 0;
			const card = document.querySelector<HTMLElement>(
				'[data-testid="consent-banner-card"]'
			);
			if (card) {
				card.focus({ preventScroll: true });
				return;
			}
			frames += 1;
			if (frames < BANNER_RETURN_FRAMES) {
				frame = requestAnimationFrame(attempt);
			}
		};
		frame = requestAnimationFrame(attempt);
		return () => {
			if (frame !== 0) {
				cancelAnimationFrame(frame);
				frame = 0;
			}
		};
	};

	/** The sheet showing, kept while it animates out. */
	interface ShownSheet {
		id: string;
		closing: boolean;
	}
</script>

<script lang="ts">
	/**
	 * The "Your Privacy Choices" dialog, driven exclusively by the policies
	 * session envelope: rights rows first, then the category group and vendor
	 * tables, with phone sheets for vendor lists.
	 */
	import { MAIN_LAYER } from '@inth/sdk/engine';
	import type { AllConsentNames, LegalLinks } from '@inth/sdk/engine';
	import { SURFACE_ROOT_ATTRIBUTE } from '@inth/sdk/runtime/page-globals';
	import { showConsentSurface } from '@inth/sdk/surface-actions';
	import { announcementText } from '@inth/sdk/surface-state';
	import {
		attachBackdropGuard,
		attachPageBlock,
		attachScrollFades,
		attachTopLayerTrap,
		deepActiveElement,
		restoreFocus,
	} from '@inth/sdk/ui/primitives/surface';
	import styles from '@inth/sdk/ui/styles/components/consent-dialog';
	import { resolveActionAppearance } from '@inth/sdk/ui/theme';
	import { legalLinkNewTabCue } from '@inth/sdk/ui/utils';
	import { untrack } from 'svelte';

	import {
		getConsentContext,
		isSessionIAB,
	} from '../../get-consent-context.svelte';
	import { getThemeContext } from '../../get-theme-context';
	import {
		getSessionSurface,
		sessionControl,
		setSessionSource,
	} from '../../session-binding';
	import ConsentButton from '../action-button.svelte';
	import { sessionLegalLinkEntries } from '../parts/session-legal-links.model';
	import { cx, foldSlots, part } from '../parts/surface-parts.model';
	import { usePhoneLayout } from '../parts/use-phone-layout.svelte';
	import { useReducedMotion } from '../parts/use-reduced-motion.svelte';
	import { useSurfaceSession } from '../parts/use-surface-session.svelte';
	import SurfaceStyles from '../surface-styles.svelte';
	import { DIALOG_SHEETS } from './dialog-sheets';
	import DoneButton from './done-button.svelte';
	import Layer from './layer.svelte';

	let {
		noStyle: localNoStyle,
		disableAnimation: localDisableAnimation,
		open: openProp,
		legalLinks: allowedLegalLinks,
		focusCleanupRef,
		initialOpener,
	}: {
		noStyle?: boolean;
		disableAnimation?: boolean;
		open?: boolean;
		legalLinks?: (keyof LegalLinks)[] | null;
		focusCleanupRef?: { current: (() => void) | null };
		initialOpener?: Element | null;
	} = $props();

	const consent = getConsentContext();
	const theme = getThemeContext();
	const surface = useSurfaceSession();
	setSessionSource('dialog');
	const envelopeSurface = getSessionSurface();
	const env = $derived(envelopeSurface?.state ?? null);
	const phoneLayout = usePhoneLayout();
	const systemMotion = useReducedMotion();
	const uid = $props.id();
	const prefix = `inth-dialog-${uid}`;

	const noStyle = $derived(localNoStyle ?? theme.noStyle ?? false);
	const animationOff = $derived(
		localDisableAnimation ?? theme.disableAnimation ?? false
	);
	const reducedMotion = $derived(animationOff || systemMotion.reduced);
	const snapshot = $derived(consent.snapshot);
	const phone = $derived(phoneLayout.phone);
	const eu = $derived(env?.settings?.orderedActions.includes('save') === true);
	const activeUI = $derived(snapshot.activeUI ?? 'none');
	const open = $derived(
		openProp !== false &&
			activeUI === 'dialog' &&
			!isSessionIAB(snapshot) &&
			env?.settings !== null &&
			env !== null
	);

	let cancelBannerFocus: (() => void) | null = null;
	const cancelPendingBannerFocus = () => {
		cancelBannerFocus?.();
		cancelBannerFocus = null;
	};
	const scheduleFocusReturningBanner = () => {
		cancelBannerFocus?.();
		cancelBannerFocus = focusReturningBanner();
		if (focusCleanupRef) {
			focusCleanupRef.current = cancelPendingBannerFocus;
		}
	};

	let shown = false;
	$effect.pre(() => {
		const wasShown = shown;
		shown = open;
		if (!wasShown || openProp !== false) {
			return;
		}
		const { kernel } = consent;
		untrack(() => {
			if (kernel.getSnapshot().activeUI !== 'dialog') {
				return;
			}
			showConsentSurface(kernel, 'none');
			if (kernel.getSnapshot().activeUI === 'banner') {
				scheduleFocusReturningBanner();
			}
		});
	});

	const edgeStyle = $derived(env?.layout?.phone.edgeStyle ?? 'inset');
	const confirmOpen = $derived(Boolean(env?.confirm));

	let backdropEl = $state<HTMLDivElement | null>(null);
	let mainEl = $state<HTMLElement | null>(null);
	let mainTitleEl = $state<HTMLHeadingElement | null>(null);
	let bodyEl = $state<HTMLDivElement | null>(null);
	let sheetEl = $state<HTMLElement | null>(null);
	let sheetTitleEl = $state<HTMLHeadingElement | null>(null);
	let sheetBodyEl = $state<HTMLDivElement | null>(null);
	let opener: Element | null = null;

	let cue = $state(0);
	let cueCount = 0;
	const showCue = function showCue() {
		cueCount += 1;
		cue = cueCount;
	};
	$effect(() => {
		if (cue === 0) {
			return;
		}
		const timer = setTimeout(() => {
			cue = 0;
		}, CUE_MS);
		return () => clearTimeout(timer);
	});

	const topSheet = $derived(
		surface.state.sheets[surface.state.sheets.length - 1] ?? null
	);
	let shownSheet = $state.raw<ShownSheet | null>(null);
	const exitsAtOnce = $derived(reducedMotion || !phone || !open);
	$effect.pre(() => {
		const top = topSheet;
		const atOnce = exitsAtOnce;
		untrack(() => {
			if (top && (shownSheet?.id !== top.id || shownSheet.closing)) {
				shownSheet = { closing: false, id: top.id };
			} else if (!top && shownSheet && (atOnce || !shownSheet.closing)) {
				shownSheet = atOnce ? null : { ...shownSheet, closing: true };
			}
		});
	});
	$effect(() => {
		const exiting = shownSheet?.closing ? shownSheet : null;
		if (!exiting) {
			return;
		}
		const timer = setTimeout(() => {
			if (shownSheet === exiting) {
				shownSheet = null;
			}
		}, SHEET_EXIT_MS);
		return () => clearTimeout(timer);
	});
	const sheetOpen = $derived(Boolean(shownSheet && !shownSheet.closing));

	$effect(() => {
		if (!phone && surface.state.sheets.length > 0) {
			untrack(() => surface.session.popSheet());
		}
	});

	$effect(() => {
		const backdrop = backdropEl;
		const main = mainEl;
		if (!(open && backdrop && main)) {
			return;
		}
		return untrack(() => {
			cancelBannerFocus?.();
			cancelBannerFocus = null;
			opener = initialOpener ?? deepActiveElement(document);
			const { kernel } = consent;
			const release = attachPageBlock(backdrop);
			const untrap = attachTopLayerTrap(main, {
				initialFocus: mainTitleEl,
				returnFocus: () => {
					const target = opener;
					opener = null;
					if (kernel.getSnapshot().activeUI === 'banner') {
						scheduleFocusReturningBanner();
					}
					return restoreFocus({
						fallbacks: RETURN_TARGETS,
						opener: target,
						root: main,
					});
				},
			});
			return () => {
				release();
				untrap();
			};
		});
	});

	$effect(() => () => {
		if (!focusCleanupRef) {
			cancelPendingBannerFocus();
		}
	});

	$effect(() => {
		const sheet = sheetEl;
		if (!(open && sheetOpen && sheet)) {
			return;
		}
		return untrack(() => {
			const { sheets } = surface.session.getState();
			const openerKey = sheets[sheets.length - 1]?.opener ?? '';
			return attachTopLayerTrap(sheet, {
				initialFocus: sheetTitleEl,
				returnFocus: () =>
					mainEl?.querySelector<HTMLElement>(`[data-opener="${openerKey}"]`) ??
					mainTitleEl,
			});
		});
	});

	$effect.pre(() => {
		if (!open) {
			return;
		}
		const { session } = surface;
		const lifting = confirmOpen;
		const current = envelopeSurface;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.defaultPrevented) {
				return;
			}
			if (lifting && current && session.getState().sheets.length === 0) {
				current.cancelOptBackIn();
				event.preventDefault();
				return;
			}
			const outcome = session.escape({ blocking: true, focusInside: true });
			if (outcome !== 'ignore') {
				event.preventDefault();
			}
		};
		document.addEventListener('keydown', onKeyDown);
		return () => document.removeEventListener('keydown', onKeyDown);
	});

	$effect(() => {
		const backdrop = backdropEl;
		if (!(open && backdrop)) {
			return;
		}
		const { session } = surface;
		return attachBackdropGuard(backdrop, {
			isBackdrop: (target) =>
				session.getState().sheets.length > 0 &&
				!(sheetEl?.contains(target) ?? false),
			onBackdrop: () => {
				session.popSheet();
			},
		});
	});

	$effect(() => {
		const body = bodyEl;
		if (!(open && body)) {
			return;
		}
		return attachScrollFades(body);
	});
	$effect(() => {
		const body = sheetBodyEl;
		if (!(open && shownSheet && body)) {
			return;
		}
		return attachScrollFades(body);
	});

	const close = () => showConsentSurface(consent.kernel, 'none');
	const popSheet = () => {
		surface.session.popSheet();
	};
	const pushSheet = (sheet: string, openerKey: string) => {
		surface.session.pushSheet(sheet, openerKey);
	};

	const legalKey: keyof LegalLinks = $derived(
		eu ? 'cookiePolicy' : 'privacyPolicy'
	);
	const legalKeys: (keyof LegalLinks)[] = $derived(
		allowedLegalLinks === undefined
			? [legalKey]
			: (allowedLegalLinks?.filter((key) => key === legalKey) ?? [])
	);
	const legal = $derived(
		env
			? sessionLegalLinkEntries(
					consent.state.legalLinks,
					legalKeys,
					env.text,
					envelopeSurface?.session.view?.legalLinks
				)[0]
			: undefined
	);
	const backdropPart = $derived(
		part(
			'consentDialog',
			foldSlots(theme.theme, ['consentDialogOverlay', 'consentDialog']),
			styles.backdrop,
			noStyle
		)
	);

	const vendorCategory = $derived(
		shownSheet?.id.startsWith(VENDOR_SHEET_PREFIX)
			? (shownSheet.id.slice(VENDOR_SHEET_PREFIX.length) as AllConsentNames)
			: null
	);
	const sessionVendorSheet = $derived(
		vendorCategory && env && envelopeSurface
			? envelopeSurface.parts.vendorSheet(env, vendorCategory)
			: null
	);
	const sheetStatus = $derived(
		shownSheet &&
			surface.state.announcement &&
			surface.state.announcement.layer === shownSheet.id
			? announcementText(surface.state.announcement)
			: ''
	);
	const mainStatus = $derived(
		surface.state.announcement?.layer === MAIN_LAYER &&
			surface.state.sheets.length === 0
			? announcementText(surface.state.announcement)
			: ''
	);
	const text = $derived({
		close: env?.slots['dialog.close'] ?? '',
		done: env?.slots['dialog.done'] ?? '',
		intro: env?.slots['dialog.intro'] ?? '',
		savedCue: env?.slots['dialog.saved-cue'] ?? '',
		title: env?.slots['dialog.title'] ?? '',
	});
	const rightLocked = $derived(
		env?.rightEntries.some(
			({ control }) =>
				control.disabled === true && env.text.noteOf(control) !== null
		) === true
	);
	const intro = $derived(!eu && rightLocked ? null : text.intro);
	const sessionEqual = $derived(
		envelopeSurface && env?.settings
			? envelopeSurface.parts.equalWeight(env.settings, theme.theme)
			: undefined
	);
	const sessionAct = (action: 'reject' | 'accept' | 'save') => {
		envelopeSurface?.actions('dialog').act(action, envelopeSurface.host);
	};
	const sessionLook = (action: 'reject' | 'accept' | 'save') =>
		sessionEqual?.shared(action) ??
		(action === 'save'
			? resolveActionAppearance(theme.theme, 'save', true)
			: ({ mode: 'stroke', variant: 'neutral' } as const));
	const sessionControlOf = (action: 'reject' | 'accept' | 'save') => {
		const id = env?.settings?.controls[action];
		return id === 'save' ? undefined : id;
	};
	const sessionLabel = (action: 'reject' | 'accept' | 'save') => {
		const id = sessionControlOf(action);
		const entry =
			id === undefined
				? undefined
				: env?.envelope?.controls.find((c) => c.id === id);
		return entry && env ? env.text.label(entry) : (env?.labels[action] ?? '');
	};
</script>

{#snippet sectionHeading(slot: 'rights' | 'choices')}
	{#if env && env.rightEntries.length > 0 && env.rowViews.length > 0}
		<h3
			class={cx(noStyle, styles.rightTitle)}
			data-testid={`consent-dialog-heading-${slot}`}
		>
			{env.slots[`dialog.heading.${slot}`]}
		</h3>
	{/if}
{/snippet}

{#snippet sessionBody()}
	{#if envelopeSurface && env}
		{@render sectionHeading('rights')}
		<envelopeSurface.parts.RightsRows
			surface={envelopeSurface}
			testIdPrefix="consent-dialog"
			idPrefix={`${prefix}-main`}
			themeKey="consentDialogRightsRow"
			{noStyle}
			onRecorded={showCue}
		/>
		{@render sectionHeading('choices')}
		<envelopeSurface.parts.CategoryGroup
			surface={envelopeSurface}
			testIdPrefix="consent-dialog"
			idPrefix={`${prefix}-main`}
			{noStyle}
			stale
			vendors={phone ? 'sheet' : 'accordion'}
			onOpenVendors={(category, openerKey) =>
				pushSheet(`${VENDOR_SHEET_PREFIX}${category}`, openerKey)}
			themeKey="consentDialogCategoryGroup"
			vendorTableThemeKey="consentDialogVendorTable"
		/>
	{/if}
{/snippet}

{#snippet sessionActions()}
	{#each env?.settings?.actionGroups ?? [] as group (group.join('-'))}
		{@const shown = group.filter(
			(action) =>
				action === 'reject' || action === 'accept' || action === 'save'
		)}
		{@const equalClass = sessionEqual?.groupClass(group)}
		{#if equalClass && shown.length > 1}
			<div class={cx(noStyle, styles.footerActions, equalClass)}>
				{@render sessionGroup(shown)}
			</div>
		{:else}
			{@render sessionGroup(shown)}
		{/if}
	{/each}
{/snippet}

{#snippet sessionGroup(group: readonly string[])}
	{#each group as action (action)}
		{#if action === 'reject' || action === 'accept' || action === 'save'}
			<ConsentButton
				action="custom-consent"
				performDefaultAction={false}
				{...sessionLook(action)}
				themeKey={action === 'save' ? 'consentDialogSaveButton' : undefined}
				{noStyle}
				disabled={action === 'save' ? !env?.canSave : undefined}
				data-action={action}
				data-early-tap="off"
				data-testid={action === 'save'
					? 'consent-dialog-save-button'
					: `consent-dialog-${action}-all`}
				envelopeControl={sessionControlOf(action)}
				onclick={() => sessionAct(action)}
			>
				{sessionLabel(action)}
			</ConsentButton>
		{/if}
	{/each}
{/snippet}

{#snippet mainFooter()}
	{#if legal}
		<a
			class={cx(noStyle, styles.quietLink)}
			href={legal.href}
			target={legal.target}
			rel={legal.rel}
			data-testid={eu
				? 'consent-dialog-legal-link-cookiePolicy'
				: 'consent-dialog-legal-link-privacyPolicy'}
		>
			{legal.label}{#if legal.opensInNewTab}<span class={styles.visuallyHidden}
					>{legalLinkNewTabCue(
						legal,
						consent.state.copy.common.opensInNewTab
					)}</span
				>{/if}
		</a>
	{:else}
		<span></span>
	{/if}
	<div class={cx(noStyle, styles.footerActions)}>
		{#if eu}
			{@render sessionActions()}
		{:else}
			<DoneButton
				cue={shownSheet ? 0 : cue}
				label={text.done}
				cueLabel={text.savedCue}
				{noStyle}
				testId="consent-dialog-done"
				onclick={close}
			/>
		{/if}
	</div>
{/snippet}

{#snippet sessionSheetFooter()}
	<span class={cx(noStyle, styles.footerNote)}>{sessionVendorSheet?.note}</span>
	<div class={cx(noStyle, styles.footerActions)}>
		<DoneButton
			cue={0}
			label={text.done}
			cueLabel={text.savedCue}
			{noStyle}
			testId="consent-dialog-sheet-done"
			onclick={popSheet}
		/>
	</div>
{/snippet}

{#if open && env}
	<SurfaceStyles
		sheets={DIALOG_SHEETS}
		{noStyle}
	/>
	<div
		bind:this={backdropEl}
		class={backdropPart.class}
		style={backdropPart.style}
		data-animation={animationOff ? 'off' : undefined}
		data-edge-style={edgeStyle}
		data-regime={eu ? 'eu' : 'us'}
		data-layout={phone ? 'phone' : 'desktop'}
		data-testid="consent-dialog-root"
		{...{ [SURFACE_ROOT_ATTRIBUTE]: 'dialog' }}
		dir={env.text.dir}
		lang={env.text.language}
		use:sessionControl={{ control: 'surface', surface: envelopeSurface }}
	>
		<Layer
			bind:layerEl={mainEl}
			bind:titleEl={mainTitleEl}
			bind:bodyEl
			idPrefix={`${prefix}-main`}
			title={text.title}
			{intro}
			closeLabel={text.close}
			onClose={close}
			footer={mainFooter}
			status={mainStatus}
			nested={false}
			top={!sheetOpen}
			depth={sheetOpen ? 1 : 0}
			{eu}
			{noStyle}
		>
			{@render sessionBody()}
		</Layer>
		{#if shownSheet && vendorCategory && sessionVendorSheet && envelopeSurface}
			<Layer
				bind:layerEl={sheetEl}
				bind:titleEl={sheetTitleEl}
				bind:bodyEl={sheetBodyEl}
				idPrefix={`${prefix}-sheet`}
				title={sessionVendorSheet.title}
				intro={sessionVendorSheet.intro}
				closeLabel={sessionVendorSheet.close}
				onClose={popSheet}
				footer={sessionSheetFooter}
				status={sheetStatus}
				nested
				top
				closing={shownSheet.closing}
				depth={0}
				{eu}
				sheetId={shownSheet.id}
				{noStyle}
			>
				<envelopeSurface.parts.CategoryGroup
					surface={envelopeSurface}
					testIdPrefix="consent-dialog"
					idPrefix={`${prefix}-sheet`}
					only={vendorCategory}
					vendors="inline"
					{noStyle}
					themeKey="consentDialogCategoryGroup"
					vendorTableThemeKey="consentDialogVendorTable"
				/>
			</Layer>
		{/if}
	</div>
{/if}
