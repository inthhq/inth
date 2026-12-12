/**
 * `<inth-consent-gate>`: keeps an embed out of the page until its consent
 * purpose (and optional service/vendor) is allowed by the policies session.
 *
 * @packageDocumentation
 */

import { NgTemplateOutlet } from '@angular/common';
import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	computed,
	contentChild,
	DestroyRef,
	Directive,
	DOCUMENT,
	effect,
	inject,
	input,
	signal,
	TemplateRef,
	untracked,
} from '@angular/core';
import {
	ɵCONSENT_GATE_SHEETS as CONSENT_GATE_SHEETS,
	ConsentButton,
	ConsentManager,
	ConsentSession,
	ConsentStyles,
	ConsentTheme,
	SURFACE_SCOPES,
	ɵNoStyleScope as NoStyleScope,
	ɵresolveNoStyle as resolveNoStyle,
	ɵoptionalBooleanAttribute as optionalBooleanAttribute,
} from '@inth/angular';
import type { AllConsentNames } from '@inth/sdk/engine';
import { grantConsentGateCategory } from '@inth/sdk/surface-actions';
import styles from '@inth/sdk/ui/styles/components/consent-gate';
import { resolveStyles, toStyleAttributeValue } from '@inth/sdk/ui/utils';

/** What a gate's placeholder template receives. */
export interface ConsentGatePlaceholderContext {
	readonly $implicit: AllConsentNames;
	readonly category: AllConsentNames;
	readonly openDialog: () => void;
}

/**
 * Marks the gated content as a template so it is created only while the
 * purpose is allowed and destroyed when consent is withdrawn.
 */
@Directive({ selector: 'ng-template[inthConsentGateContent]' })
export class ConsentGateContent {
	/** @internal */
	readonly template = inject<TemplateRef<void>>(TemplateRef);
}

/**
 * Replaces the gate's built-in placeholder while the purpose is denied.
 */
@Directive({ selector: 'ng-template[inthConsentGatePlaceholder]' })
export class ConsentGatePlaceholder {
	/** @internal */
	readonly template =
		inject<TemplateRef<ConsentGatePlaceholderContext>>(TemplateRef);

	/** @internal */
	static ngTemplateContextGuard(
		_directive: ConsentGatePlaceholder,
		// oxlint-disable-next-line no-unused-vars -- The type predicate below names it.
		context: unknown
	): context is ConsentGatePlaceholderContext {
		return true;
	}
}

/**
 * Renders its content only while one consent purpose (and optional service)
 * is allowed by the policies session, and a placeholder otherwise.
 *
 * @example
 * ```html
 * <inth-consent-gate category="analytics" class="video">
 *   <iframe title="YouTube video" src="https://www.youtube-nocookie.com/embed/…"></iframe>
 * </inth-consent-gate>
 * ```
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [ConsentButton, NgTemplateOutlet],
	providers: [NoStyleScope],
	selector: 'inth-consent-gate',
	styles: ':host { display: block; }',
	template: `
		@if (ready()) {
			@if (allowed()) {
				@if (contentTemplate(); as content) {
					<ng-container [ngTemplateOutlet]="content.template" />
				} @else {
					<ng-content />
				}
			} @else if (placeholderTemplate()) {
				<ng-container
					[ngTemplateOutlet]="placeholderTemplate()!.template"
					[ngTemplateOutletContext]="placeholderContext()"
				/>
			} @else {
				<div
					[class]="placeholderStyle().className || ''"
					[style]="placeholderStyleAttribute()"
					data-testid="consent-gate-placeholder"
				>
					<div
						[class]="titleStyle().className || ''"
						[style]="titleStyleAttribute()"
						data-testid="consent-gate-title"
					>
						{{ title() }}
					</div>
					@if (!policyBlocked()) {
						<button
							inth-consent-button
							[action]="'customize'"
							[performDefaultAction]="false"
							(click)="grant()"
							[variant]="'primary'"
							[mode]="'stroke'"
							[size]="'small'"
							[noStyle]="resolvedNoStyle()"
							[class]="buttonStyle().className || ''"
							[style]="buttonStyleAttribute()"
							data-testid="consent-gate-button"
						>
							{{ actionLabel() }}
						</button>
					}
				</div>
			}
		}
	`,
})
export class ConsentGate {
	readonly #consent = inject(ConsentManager);
	readonly #theme = inject(ConsentTheme);
	readonly #styles = inject(ConsentStyles);
	readonly #session = inject(ConsentSession);

	/** The purpose whose permission the content needs. */
	readonly category = input.required<AllConsentNames>();
	/** Optional service/vendor id the content also needs (`has({ service })`). */
	readonly vendor = input<string | undefined>(undefined);
	/** Drop Inth's classes from the built-in placeholder. Defaults to the provider's `noStyle`. */
	readonly noStyle = input<boolean | undefined, unknown>(undefined, {
		transform: optionalBooleanAttribute,
	});

	/** @internal */
	protected readonly contentTemplate = contentChild(ConsentGateContent);
	/** @internal */
	protected readonly placeholderTemplate = contentChild(ConsentGatePlaceholder);

	/** @internal */
	protected readonly ready = signal(false);

	/** @internal */
	protected readonly resolvedNoStyle = resolveNoStyle(this.noStyle);

	/** @internal */
	protected readonly allowed = computed(() => {
		const category = this.category();
		const vendor = this.vendor();
		// The kernel's grant stands while the session catches up: a banner tap
		// the page applied before the engine is in the kernel's snapshot before
		// the session records it. Reading only the session then would close the
		// gate for a moment and load its content again.
		if (
			this.#consent.has(category) &&
			(vendor === undefined || this.#consent.isVendorAllowed(vendor))
		) {
			return true;
		}
		// Keep the two checks on the same snapshot. A supplied session
		// can disagree with the kernel about both grants.
		return (
			this.#session.envelope() !== null &&
			this.#session.has(category) &&
			(vendor === undefined || this.#session.has({ service: vendor }))
		);
	});

	readonly #translations = this.#consent.copy;

	readonly #categoryTitle = computed(() => {
		const category = this.category();
		return (
			this.#translations().consentTypes?.[category]?.title ??
			(category as string)
		);
	});

	/**
	 * True when the resolved policy prohibits this purpose (no control can grant
	 * it), so the built-in placeholder omits the preferences button.
	 *
	 * @internal
	 */
	protected readonly policyBlocked = computed(() => {
		const category = this.category();
		if (category === 'necessary') {
			return false;
		}
		this.#session.state();
		const sessionGates = (
			this.#session.session as {
				readonly gates?: ReadonlyMap<
					string,
					{ readonly reasons: readonly { readonly kind: string }[] }
				>;
			}
		).gates;
		const gate =
			sessionGates?.get(`purpose:${category}`) ??
			this.#consent.gates().get(`purpose:${category}`);
		return (
			gate?.reasons?.some((reason) => reason.kind === 'prohibited') === true
		);
	});

	/** @internal */
	protected readonly title = computed(() => {
		const copy = this.#translations().consentGate;
		if (this.policyBlocked()) {
			return (
				copy?.policyBlocked ??
				"This content is unavailable under your region's consent policy."
			);
		}
		return (
			copy?.title ?? 'Accept {category} consent to view this content.'
		).replace('{category}', this.#categoryTitle());
	});

	/** @internal */
	protected readonly actionLabel = computed(() =>
		(
			this.#translations().consentGate?.actionButton ??
			'Enable {category} consent'
		).replace('{category}', this.#categoryTitle())
	);

	/** @internal */
	protected readonly placeholderStyle = computed(() => {
		const noStyle = this.resolvedNoStyle();
		return resolveStyles(
			'consentGate',
			this.#theme.theme(),
			{ baseClassName: styles.placeholder, noStyle },
			noStyle
		);
	});

	/** @internal */
	protected readonly placeholderStyleAttribute = computed(
		() => toStyleAttributeValue(this.placeholderStyle().style) ?? null
	);

	/** @internal */
	protected readonly titleStyle = computed(() => {
		const noStyle = this.resolvedNoStyle();
		return resolveStyles(
			'consentGateTitle',
			this.#theme.theme(),
			{ baseClassName: styles.title, noStyle },
			noStyle
		);
	});

	/** @internal */
	protected readonly titleStyleAttribute = computed(
		() => toStyleAttributeValue(this.titleStyle().style) ?? null
	);

	/** @internal */
	protected readonly buttonStyle = computed(() => {
		const noStyle = this.resolvedNoStyle();
		return resolveStyles(
			'consentGateButton',
			this.#theme.theme(),
			{ noStyle },
			noStyle
		);
	});

	/** @internal */
	protected readonly buttonStyleAttribute = computed(
		() => toStyleAttributeValue(this.buttonStyle().style) ?? ''
	);

	/**
	 * The built-in button's action: grant the category alone. Every other
	 * category keeps its current value. A gate with a `vendor`, or a grant
	 * the policy can't take on its own, opens the consent dialog instead.
	 *
	 * @internal
	 */
	protected async grant(): Promise<void> {
		const kernel = untracked(this.#consent.kernel);
		const granted =
			this.vendor() === undefined &&
			(await grantConsentGateCategory(kernel, this.category()));
		if (!granted) {
			this.#consent.setActiveUI('dialog');
		}
	}

	/** @internal */
	protected readonly placeholderContext = computed(
		(): ConsentGatePlaceholderContext => ({
			$implicit: this.category(),
			category: this.category(),
			openDialog: () => this.#consent.setActiveUI('dialog'),
		})
	);

	constructor() {
		const destroyRef = inject(DestroyRef);
		const view = inject(DOCUMENT).defaultView;
		// Tells the kernel the page uses this category, as a script or an
		// iframe that names one does.
		effect(() => {
			const kernel = this.#consent.kernel();
			const category = this.category();
			untracked(() => kernel.set.registerConsentCategories([category]));
		});
		effect(() => {
			if (this.ready() && !this.allowed() && !this.placeholderTemplate()) {
				this.#styles.ensure(
					CONSENT_GATE_SHEETS,
					this.resolvedNoStyle(),
					SURFACE_SCOPES.gate
				);
			}
		});
		afterNextRender(() => {
			if (!view?.requestAnimationFrame) {
				this.ready.set(true);
				return;
			}
			const frame = view.requestAnimationFrame(() => this.ready.set(true));
			destroyRef.onDestroy(() => view.cancelAnimationFrame(frame));
		});
	}
}
