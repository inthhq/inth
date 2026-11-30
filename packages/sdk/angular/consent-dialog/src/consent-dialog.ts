import { isPlatformBrowser } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	effect,
	inject,
	InjectionToken,
	input,
	inputBinding,
	output,
	outputBinding,
	PendingTasks,
	PLATFORM_ID,
	signal,
	untracked,
	viewChild,
	ViewContainerRef,
} from '@angular/core';
import type { ComponentRef, Type } from '@angular/core';
import {
	ConsentManager,
	registerDialogWarmer,
	ɵloadConsentDialogBody as loadConsentDialogBody,
	ɵreturnFocusAfterDialog as returnFocusAfterDialog,
} from '@inth/angular';
import type { ɵConsentDialogBody as ConsentDialogBody } from '@inth/angular';
import { ConsentDialogTrigger } from '@inth/angular/consent-dialog-trigger';
import type { ActiveUI } from '@inth/sdk/engine';

import type {
	ConsentDialogLegalLinks,
	ConsentDialogTriggerOptions,
} from './consent-dialog-options.model';

/**
 * Loads the dialog's body, a chunk of its own with its stylesheets.
 * Provide another to test what a page loads.
 *
 * @internal
 */
export const CONSENT_DIALOG_BODY = new InjectionToken<
	() => Promise<Type<ConsentDialogBody>>
>('INTH_CONSENT_DIALOG_BODY', {
	factory: () => loadConsentDialogBody,
});

/**
 * The "Your Privacy Choices" dialog rendered from the policies session's
 * envelope. Opens when `ConsentManager.activeUI()` is `'dialog'`.
 *
 * Under an IAB TCF policy with IAB configured, `<inth-iab-consent-dialog>`
 * owns preferences and this host loads no body chunk.
 *
 * @example
 * ```html
 * <inth-consent-banner />
 * <inth-consent-dialog [legalLinks]="['privacyPolicy']" />
 * ```
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: { ngSkipHydration: 'true' },
	imports: [ConsentDialogTrigger],
	selector: 'inth-consent-dialog',
	template: `@if (triggerOptions(); as trigger) {
			@defer (on immediate) {
				<inth-consent-dialog-trigger
					[defaultPosition]="trigger.defaultPosition ?? 'bottom-right'"
					[persistPosition]="trigger.persistPosition ?? true"
					[showWhen]="trigger.showWhen ?? 'always'"
					[size]="trigger.size ?? 'md'"
					[label]="trigger.label"
					[noStyle]="trigger.noStyle ?? noStyle()"
					[rootClass]="trigger.rootClass"
					(triggerClick)="openFromTrigger($event)"
				/>
			}
		}
		<ng-container #body />`,
})
export class ConsentDialog {
	readonly #consent = inject(ConsentManager);

	/** Control the open state. Unset follows `ConsentManager.activeUI()`. */
	readonly open = input<boolean | undefined>(undefined);
	/** Emits `false` when a controlled dialog closes, and `true` when its floating trigger asks to open it. */
	readonly openChange = output<boolean>();
	/** Drop the stock classes. Defaults to the provider's `noStyle`. */
	readonly noStyle = input<boolean | undefined>(undefined);
	/** Skip enter and exit animations. Defaults to the provider's setting. */
	readonly disableAnimation = input<boolean | undefined>(undefined);
	/** Which of the provider's legal links the dialog shows. */
	readonly legalLinks = input<ConsentDialogLegalLinks | undefined>(undefined);
	/** Render a `<inth-consent-dialog-trigger>` with the dialog. */
	readonly showTrigger = input<boolean | ConsentDialogTriggerOptions>(false);

	/**
	 * Whether this dialog applies to the active policy. Under an IAB TCF policy
	 * with IAB configured, `<inth-iab-consent-dialog>` renders instead.
	 *
	 * @internal
	 */
	protected readonly applies = computed(() => !this.#consent.isIabActive());

	readonly #opening = computed(
		() =>
			this.applies() && (this.open() ?? this.#consent.activeUI() === 'dialog')
	);

	/** @internal */
	protected readonly triggerOptions = computed(
		(): ConsentDialogTriggerOptions | null => {
			const trigger = this.showTrigger();
			if (trigger === true) {
				return {};
			}
			return trigger === false ? null : trigger;
		}
	);

	#surfaceBeforeDialog: ActiveUI = 'none';

	readonly #loadBody = inject(CONSENT_DIALOG_BODY);
	readonly #pendingTasks = inject(PendingTasks);
	private readonly body = viewChild('body', { read: ViewContainerRef });
	readonly #bodyType = signal<Type<ConsentDialogBody> | null>(null);
	#loading = false;
	#dialog: ComponentRef<ConsentDialogBody> | undefined;

	async #load(): Promise<void> {
		if (this.#loading || untracked(this.#bodyType)) {
			return;
		}
		this.#loading = true;
		const done = this.#pendingTasks.add();
		try {
			const type = await this.#loadBody();
			this.#bodyType.set(type);
			this.#attach(type);
		} catch {
			if (untracked(this.#opening)) {
				this.restorePreviousSurface();
				if (untracked(this.open) === true) {
					this.openChange.emit(false);
				}
			}
		} finally {
			this.#loading = false;
			done();
		}
	}

	#attach(type: Type<ConsentDialogBody>): void {
		const body = this.body();
		if (!body || this.#dialog) {
			return;
		}
		this.#dialog = body.createComponent(type, {
			bindings: [
				inputBinding('open', this.open),
				outputBinding<boolean>('openChange', (open) =>
					this.openChange.emit(open)
				),
				inputBinding('noStyle', this.noStyle),
				inputBinding('disableAnimation', this.disableAnimation),
				inputBinding('legalLinks', this.legalLinks),
			],
		});
	}

	constructor() {
		if (!isPlatformBrowser(inject(PLATFORM_ID))) {
			return;
		}
		const destroyRef = inject(DestroyRef);

		destroyRef.onDestroy(
			registerDialogWarmer(() => {
				if (!untracked(this.applies)) {
					return;
				}
				void this.#load();
			})
		);
		effect(() => {
			if (this.#opening()) {
				untracked(() => {
					void this.#load();
				});
			}
		});
		effect(() => {
			const type = this.#bodyType();
			if (type && this.body()) {
				untracked(() => this.#attach(type));
			}
		});

		returnFocusAfterDialog(this.open, (previous) => {
			this.#surfaceBeforeDialog = previous;
		});
	}

	/** @internal */
	protected openFromTrigger(event: MouseEvent): void {
		if (this.open() === false) {
			event.preventDefault();
			this.openChange.emit(true);
		}
	}

	/** @internal */
	protected restorePreviousSurface(): void {
		if (
			this.open() === undefined &&
			untracked(this.#consent.activeUI) === 'dialog'
		) {
			this.#consent.setActiveUI(this.#surfaceBeforeDialog);
		}
	}
}
