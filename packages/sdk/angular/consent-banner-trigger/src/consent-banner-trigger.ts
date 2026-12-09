import { isPlatformBrowser, NgTemplateOutlet } from '@angular/common';
import {
	afterNextRender,
	afterRenderEffect,
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	effect,
	inject,
	input,
	linkedSignal,
	output,
	PLATFORM_ID,
	signal,
	untracked,
	viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import {
	ConsentManager,
	ConsentSession,
	ConsentStyles,
	ConsentTheme,
	holdIdleDialogWarming,
	Portal,
	SURFACE_SCOPES,
	TRIGGER_SHEETS,
	warmDialog,
	ɵBrandMarkIcon as BrandMarkIcon,
	ɵNoStyleScope as NoStyleScope,
	ɵPrivacyChoicesIcon as PrivacyChoicesIcon,
	ɵresolveNoStyle as resolveNoStyle,
} from '@inth/angular';
import type {
	ConsentBannerTriggerIcon as SchemaTriggerIcon,
	ConsentBannerTriggerVisibility,
} from '@inth/sdk/schema/config';
import { resolveTriggerLabels } from '@inth/sdk/surface-state';
import styles from '@inth/sdk/ui/styles/components/consent-banner-trigger';
import type { ClassNameStyle } from '@inth/sdk/ui/theme';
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

import { DevToolsIcon } from './dev-tools-icon';

/** The corner the trigger sits in. */
export type ConsentBannerTriggerPosition = CornerPosition;

export type { ConsentBannerTriggerVisibility } from '@inth/sdk/schema/config';

export type ConsentBannerTriggerSize = 'sm' | 'md' | 'lg';

/**
 * Icon inside the trigger.
 * - `'privacy-choices'` - The choicemark (https://choicemark.org), the default
 * - `'branding'` - The c15t or INTH mark, following the branding setting
 */
export type ConsentBannerTriggerIcon = Extract<
	SchemaTriggerIcon,
	'privacy-choices' | 'branding'
>;

/**
 * The trigger `<inth-provider>` renders when `showTrigger` is an object:
 * the inputs of `<inth-consent-banner-trigger>`.
 */
export interface ConsentBannerTriggerOptions {
	defaultPosition?: ConsentBannerTriggerPosition;
	persistPosition?: boolean;
	showWhen?: ConsentBannerTriggerVisibility;
	size?: ConsentBannerTriggerSize;
	icon?: ConsentBannerTriggerIcon;
	noStyle?: boolean;
	rootClass?: string;
}

const joinStyles = function joinStyles(
	...parts: (string | undefined)[]
): string | null {
	return parts.filter(Boolean).join(';') || null;
};

/**
 * A floating button that opens the consent dialog, so visitors can change
 * their choice later. Drag it to another corner; it remembers the corner.
 *
 * @example
 * ```html
 * <inth-consent-banner-trigger defaultPosition="bottom-left" size="sm" />
 * ```
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		BrandMarkIcon,
		DevToolsIcon,
		NgTemplateOutlet,
		Portal,
		PrivacyChoicesIcon,
	],
	providers: [NoStyleScope],
	selector: 'inth-consent-banner-trigger',
	template: `<ng-template #triggerIcon>
			@if (icon() === 'branding') {
				<svg
					inth-brand-mark-icon
					[mark]="brandMark()"
				></svg>
			} @else {
				<svg inth-privacy-choices-icon></svg>
			}
		</ng-template>
		@if (visible()) {
			<div inthPortal>
				@if (showToolbar()) {
					<div
						#toolbar
						[class]="toolbarStyle().className || ''"
						[attr.style]="toolbarAttributeStyle()"
						role="toolbar"
						tabindex="-1"
						dir="ltr"
						[attr.aria-label]="labels().toolbarLabel"
						aria-orientation="horizontal"
						[attr.data-corner]="corner()"
						data-inth-trigger-toolbar="true"
						data-inth-trigger="true"
						[attr.data-disable-animation]="theme.disableAnimation() ? '' : null"
						[attr.data-dragging]="isDragging() || null"
						[attr.data-snapping]="isSnapping() || null"
						(keydown)="moveToolbarFocus($event)"
						(pointerdown)="startDrag($event)"
						(pointermove)="drag($event)"
						(pointerup)="endDrag($event)"
						(pointercancel)="cancelDrag()"
					>
						@for (item of toolbarItems(); track item) {
							@if (item === 'devtools') {
								<button
									type="button"
									[class]="devToolsItemStyle().className || ''"
									[attr.style]="styleOf(devToolsItemStyle())"
									[attr.tabindex]="tabStopItem() === item ? 0 : -1"
									[attr.aria-label]="labels().devToolsLabel"
									[attr.aria-expanded]="launcher().isOpen"
									data-inth-trigger-action="devtools"
									data-inth-trigger-item="devtools"
									(click)="toggleDevTools($event)"
									(focus)="focusedItem.set(item)"
								>
									<span
										[class]="toolbarIconStyle().className || ''"
										[attr.style]="styleOf(toolbarIconStyle())"
										aria-hidden="true"
									>
										<span
											[class]="iconStyle().className || ''"
											[attr.style]="styleOf(iconStyle())"
										>
											<svg inth-dev-tools-icon></svg>
										</span>
									</span>
								</button>
							} @else {
								<button
									type="button"
									[class]="preferencesItemStyle().className || ''"
									[attr.style]="styleOf(preferencesItemStyle())"
									[attr.tabindex]="tabStopItem() === item ? 0 : -1"
									[attr.aria-label]="resolvedLabel()"
									data-inth-trigger-action="preferences"
									data-inth-trigger-item="preferences"
									(click)="openDialog($event)"
									(pointerenter)="warm()"
									(focus)="focusedItem.set(item); warm()"
									data-testid="consent-dialog-trigger"
								>
									<span
										[class]="toolbarIconStyle().className || ''"
										[attr.style]="styleOf(toolbarIconStyle())"
										aria-hidden="true"
									>
										<span
											[class]="iconStyle().className || ''"
											[attr.style]="styleOf(iconStyle())"
										>
											<ng-container [ngTemplateOutlet]="triggerIcon" />
										</span>
									</span>
								</button>
							}
						}
					</div>
				} @else {
					<button
						#button
						type="button"
						[class]="triggerStyle().className || ''"
						[attr.style]="buttonStyle()"
						data-inth-trigger="true"
						[attr.data-disable-animation]="theme.disableAnimation() ? '' : null"
						[attr.aria-label]="resolvedLabel()"
						(click)="openDialog($event)"
						(pointerdown)="startDrag($event)"
						(pointermove)="drag($event)"
						(pointerup)="endDrag($event)"
						(pointercancel)="cancelDrag()"
						(pointerenter)="warm()"
						(focus)="warm()"
						data-testid="consent-dialog-trigger"
					>
						<span
							[class]="iconStyle().className || ''"
							[attr.style]="styleOf(iconStyle())"
							aria-hidden="true"
						>
							<ng-container [ngTemplateOutlet]="triggerIcon" />
						</span>
					</button>
				}
			</div>
		}`,
})
export class ConsentBannerTrigger {
	/** @internal */
	protected readonly consent = inject(ConsentManager);
	readonly #session = inject(ConsentSession);
	/** @internal */
	protected readonly brandMark = computed(() =>
		resolveBrandMark(this.consent.branding())
	);
	/** @internal */
	protected readonly theme = inject(ConsentTheme);
	readonly #styles = inject(ConsentStyles);

	readonly defaultPosition =
		input<ConsentBannerTriggerPosition>('bottom-right');
	readonly persistPosition = input(true);
	readonly showWhen = input<ConsentBannerTriggerVisibility>('always');
	readonly size = input<ConsentBannerTriggerSize>('md');
	/** Icon inside the trigger. */
	readonly icon = input<ConsentBannerTriggerIcon>('privacy-choices');
	readonly noStyle = input<boolean | undefined>(undefined);
	readonly rootClass = input<string | undefined>(undefined);
	readonly #resolvedNoStyle = resolveNoStyle(this.noStyle);

	readonly triggerClick = output<MouseEvent>();
	readonly positionChange = output<ConsentBannerTriggerPosition>();

	/** @internal */
	protected readonly corner = linkedSignal<CornerPosition>(() =>
		this.defaultPosition()
	);
	readonly #dragState = signal<DragState>(createInitialDragState());
	/** @internal */
	protected readonly isSnapping = signal(false);
	readonly #drag = createTriggerDrag({
		corner: () => this.corner(),
		onCorner: (next) => {
			this.isSnapping.set(true);
			this.corner.set(next);
			this.positionChange.emit(next);
		},
		onDrag: (state) => this.#dragState.set(state),
		persist: () => this.persistPosition(),
	});

	/** @internal */
	protected readonly isDragging = computed(() => this.#dragState().isDragging);

	readonly #translations = this.consent.copy;
	/** @internal */
	protected readonly labels = computed(() =>
		resolveTriggerLabels(this.#translations())
	);
	/** @internal */
	protected readonly resolvedLabel = computed(() => {
		const fromSession = this.#session.surfaceText().ui('trigger.label');
		return fromSession || this.labels().label;
	});

	/** @internal */
	protected readonly visible = computed(() =>
		isTriggerVisible({
			dialogOpen:
				this.consent.activeUI() === 'dialog' ||
				this.consent.optOutConfirmationOpen(),
			hasConsentPreferences:
				this.consent.hasConsentPreferences() ||
				this.#session.state().settings !== null,
			promptOwed:
				this.#session.state().banner !== null ||
				this.consent.firstLayer() !== 'none',
			showWhen: this.showWhen(),
		})
	);

	readonly #launcherClaim = Symbol('ConsentBannerTrigger');
	/** @internal */
	protected readonly launcher = signal<DevToolsLauncherSnapshot>(
		EMPTY_DEVTOOLS_LAUNCHER_SNAPSHOT
	);
	/** @internal */
	protected readonly showToolbar = computed(
		() => this.visible() && this.launcher().instance !== null
	);
	readonly #devTools = computed<DevToolsLauncherTarget | null>(() => {
		const launcher = this.launcher();
		return launcher.owner === this.#launcherClaim ? launcher.instance : null;
	});

	private readonly toolbar = viewChild<ElementRef<HTMLDivElement>>('toolbar');
	private readonly button = viewChild<ElementRef<HTMLButtonElement>>('button');

	/** @internal */
	protected readonly toolbarItems = computed<readonly TriggerToolbarItem[]>(
		() => (this.#devTools() ? toolbarOrder(this.corner()) : ['preferences'])
	);
	/** @internal */
	protected readonly focusedItem = signal<TriggerToolbarItem | undefined>(
		undefined
	);
	/** @internal */
	protected readonly tabStopItem = computed(() => {
		const focused = this.focusedItem();
		const items = this.toolbarItems();
		return focused && items.includes(focused) ? focused : items[0];
	});

	readonly #positionClass = computed(() => {
		const map: Record<CornerPosition, string | undefined> = {
			'bottom-left': styles.bottomLeft,
			'bottom-right': styles.bottomRight,
			'top-left': styles.topLeft,
			'top-right': styles.topRight,
		};
		return map[this.corner()] || '';
	});
	readonly #sizeClass = computed(() => {
		const map: Record<ConsentBannerTriggerSize, string | undefined> = {
			lg: styles.lg,
			md: styles.md,
			sm: styles.sm,
		};
		return map[this.size()] || '';
	});
	readonly #dragStyle = computed(() => {
		const state = this.#dragState();
		return state.isDragging
			? `transform: translate(${state.currentX - state.startX}px, ${state.currentY - state.startY}px); transition: none;`
			: 'transform: none;';
	});

	/** @internal */
	protected readonly triggerStyle = computed(() =>
		this.#resolve(
			'consentBannerTrigger',
			[
				styles.trigger,
				this.#positionClass(),
				this.#sizeClass(),
				this.isDragging() && styles.dragging,
				this.isSnapping() && styles.snapping,
			],
			this.rootClass()
		)
	);
	/** @internal */
	protected readonly iconStyle = computed(() =>
		this.#resolve('consentBannerTriggerIcon', styles.icon)
	);
	/** @internal */
	protected readonly toolbarStyle = computed(() =>
		this.#resolve('consentBannerTriggerToolbar', [
			styles.toolbar,
			this.#positionClass(),
			this.isDragging() && styles.dragging,
			this.isSnapping() && styles.snapping,
		])
	);
	/** @internal */
	protected readonly preferencesItemStyle = computed(() =>
		this.#resolve(
			'consentBannerTriggerToolbarItem',
			[styles.toolbarItem, this.#sizeClass()],
			this.rootClass()
		)
	);
	/** @internal */
	protected readonly devToolsItemStyle = computed(() =>
		this.#resolve('consentBannerTriggerToolbarItem', [
			styles.toolbarItem,
			this.#sizeClass(),
		])
	);
	/** @internal */
	protected readonly toolbarIconStyle = computed(() =>
		this.#resolve('consentBannerTriggerToolbarIcon', styles.toolbarIcon)
	);
	/** @internal */
	protected readonly toolbarAttributeStyle = computed(() =>
		joinStyles(
			toStyleAttributeValue(this.toolbarStyle().style),
			this.#dragStyle()
		)
	);
	/** @internal */
	protected readonly buttonStyle = computed(() =>
		joinStyles(
			toStyleAttributeValue(this.triggerStyle().style),
			this.#dragStyle()
		)
	);

	constructor() {
		effect(() => {
			if (this.visible()) {
				this.#styles.ensure(
					TRIGGER_SHEETS,
					this.#resolvedNoStyle(),
					SURFACE_SCOPES.trigger
				);
			}
		});

		if (!isPlatformBrowser(inject(PLATFORM_ID))) {
			return;
		}

		afterNextRender(() => {
			if (untracked(this.persistPosition)) {
				const persisted = getPersistedPosition();
				if (persisted) {
					this.corner.set(persisted);
				}
			}
		});

		effect((onCleanup) => {
			if (this.visible()) {
				onCleanup(holdIdleDialogWarming(this.theme.preloadDialog()));
			}
		});

		effect((onCleanup) => {
			const kernel = this.consent.kernel();
			const read = () => {
				this.launcher.set(getDevToolsLauncherSnapshot(kernel));
			};
			untracked(read);
			onCleanup(subscribeDevToolsLauncher(kernel, read));
		});

		effect((onCleanup) => {
			if (this.showToolbar()) {
				onCleanup(
					claimDevToolsLauncher(
						untracked(this.consent.kernel),
						this.#launcherClaim
					)
				);
			}
		});

		afterRenderEffect((onCleanup) => {
			if (!this.isSnapping()) {
				return;
			}
			const element =
				this.toolbar()?.nativeElement ?? this.button()?.nativeElement;
			if (!element) {
				this.isSnapping.set(false);
				return;
			}
			onCleanup(
				onSnapEnd(element, () => {
					this.isSnapping.set(false);
				})
			);
		});

		effect((onCleanup) => {
			const target = this.#devTools();
			const element = this.toolbar()?.nativeElement;
			const corner = this.corner();
			if (!target || !element || this.isDragging()) {
				return;
			}
			onCleanup(
				followDevToolsDock(element, corner, (placement) =>
					target.dock(placement)
				)
			);
		});

		inject(DestroyRef).onDestroy(() => this.#drag.pointerCancel());
	}

	/** @internal */
	protected styleOf(style: ClassNameStyle): string | null {
		return toStyleAttributeValue(style.style) ?? null;
	}

	/** @internal */
	protected warm(): void {
		warmDialog();
	}

	/** @internal */
	protected startDrag(event: PointerEvent): void {
		if (event.button === 0) {
			this.isSnapping.set(false);
		}
		this.#drag.pointerDown(event);
	}

	/** @internal */
	protected drag(event: PointerEvent): void {
		this.#drag.pointerMove(event);
	}

	/** @internal */
	protected endDrag(event: PointerEvent): void {
		this.#drag.pointerUp(event);
	}

	/** @internal */
	protected cancelDrag(): void {
		this.#drag.pointerCancel();
	}

	/** @internal */
	protected toggleDevTools(event: MouseEvent): void {
		if (this.#drag.endsDrag(event)) {
			return;
		}
		this.#devTools()?.toggle();
	}

	/** @internal */
	protected moveToolbarFocus(event: KeyboardEvent): void {
		const next = nextToolbarItem(
			this.toolbarItems(),
			this.tabStopItem(),
			event.key
		);
		if (!next) {
			return;
		}
		event.preventDefault();
		this.focusedItem.set(next);
		this.toolbar()
			?.nativeElement.querySelector<HTMLElement>(
				`[data-inth-trigger-item="${next}"]`
			)
			?.focus();
	}

	/** @internal */
	protected openDialog(event: MouseEvent): void {
		if (this.#drag.endsDrag(event)) {
			return;
		}
		this.triggerClick.emit(event);
		if (!event.defaultPrevented) {
			this.consent.setActiveUI('dialog');
		}
	}

	#resolve(
		key: Parameters<typeof resolveStyles>[0],
		baseClassName: ClassNameStyle['baseClassName'],
		className?: string
	): ClassNameStyle {
		const noStyle = this.#resolvedNoStyle();
		return resolveStyles(
			key,
			this.theme.theme(),
			{ baseClassName, className, noStyle },
			noStyle
		);
	}
}
