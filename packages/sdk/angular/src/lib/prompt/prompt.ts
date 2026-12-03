import { isPlatformBrowser } from '@angular/common';
import {
	afterRenderEffect,
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	effect,
	inject,
	input,
	inputBinding,
	PendingTasks,
	PLATFORM_ID,
	signal,
	untracked,
	viewChild,
	ViewContainerRef,
} from '@angular/core';
import type { ComponentRef } from '@angular/core';
import type { ConsentContainer, ConsentEdgeStyle } from '@inth/sdk/engine';
import { EARLY_TAP_STYLE_ID } from '@inth/sdk/runtime/page-globals';
import { showConsentSurface } from '@inth/sdk/surface-actions';

import { ConsentManager } from '../core/consent-manager';
import { ConsentTheme } from '../core/consent-theme';
import { NoStyleScope, resolveNoStyle } from '../core/no-style-scope';
import { ConsentSession, SESSION_LAYER } from '../shared/consent-session';
import type { LegalLinkSelection } from '../shared/inline-legal-links';
import { PROMPT_LOADERS } from './prompt-loaders';
import type { PromptSurfaceOptions, PromptSurfaceType } from './prompt-loaders';

/** The banner's buttons, by the action each one takes. */
export type ConsentBannerButton = 'reject' | 'accept' | 'customize' | 'dismiss';

/** Action groups for the banner footer: one id, or ids grouped together. */
export type ConsentBannerLayout = (
	| ConsentBannerButton
	| ConsentBannerButton[]
)[];

const sameOptions = function sameOptions(
	a: PromptSurfaceOptions | null,
	b: PromptSurfaceOptions | null
): boolean {
	if (a === null || b === null) {
		return a === b;
	}
	return (
		(Object.keys(a) as (keyof PromptSurfaceOptions)[]).every(
			(key) =>
				key === 'container' || key === 'actionGroups' || a[key] === b[key]
		) &&
		JSON.stringify(a.container) === JSON.stringify(b.container) &&
		JSON.stringify(a.actionGroups) === JSON.stringify(b.actionGroups)
	);
};

/**
 * The cookie banner: the first prompt a visitor sees while a choice or a
 * notice is owed by the policies session, as a Card, Banner or Drawer.
 *
 * The policy decides the copy, container, edge style, page blocking and actions.
 *
 * The prompt and its container load lazily once a choice or notice is owed.
 * Under an IAB TCF policy with IAB configured, `<inth-iab-consent-banner>`
 * renders instead.
 *
 * @example
 * ```html
 * <inth-consent-banner [legalLinks]="['privacyPolicy']" />
 * ```
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [NoStyleScope, { provide: SESSION_LAYER, useValue: 'first' }],
	selector: 'inth-consent-banner',
	template: `<ng-container #outlet />`,
})
export class ConsentBanner {
	readonly #consent = inject(ConsentManager);
	readonly #theme = inject(ConsentTheme);
	readonly #loaders = inject(PROMPT_LOADERS);
	readonly #pendingTasks = inject(PendingTasks);
	readonly #browser = isPlatformBrowser(inject(PLATFORM_ID));
	readonly #session = inject(ConsentSession);

	/** Drop the stock classes. Defaults to the provider's `noStyle`. */
	readonly noStyle = input<boolean | undefined>(undefined);
	/** Skip enter and exit motion. Defaults to the provider's setting. */
	readonly disableAnimation = input<boolean | undefined>(undefined);
	/** Ignored: wording comes from the policy. Kept only for dev warning. */
	readonly heading = input<string | undefined>(undefined);
	/** Ignored: wording comes from the policy. Kept only for dev warning. */
	readonly description = input<string | undefined>(undefined);
	/** Ignored: wording comes from the policy. Kept only for dev warning. */
	readonly rejectButtonText = input<string | undefined>(undefined);
	/** Ignored: wording comes from the policy. Kept only for dev warning. */
	readonly customizeButtonText = input<string | undefined>(undefined);
	/** Ignored: wording comes from the policy. Kept only for dev warning. */
	readonly acceptButtonText = input<string | undefined>(undefined);
	/** Ignored: wording comes from the policy. Kept only for dev warning. */
	readonly dismissButtonText = input<string | undefined>(undefined);
	/** Which legal links follow the description. Unset shows privacy and cookie policies; `null` shows none. */
	readonly legalLinks = input<LegalLinkSelection | undefined>(undefined);
	/**
	 * Show the first layer when the policy owes a choice. Set `false` when
	 * your own headless prompt asks first: the banner then shows only when a
	 * link, the trigger, a ConsentGate or `setActiveUI('dialog')` reopens it.
	 * @default true
	 */
	readonly showPrompt = input(true);
	/** @deprecated Ignored: container comes from the policy. */
	readonly container = input<ConsentContainer | undefined>(undefined);
	/** @deprecated Ignored: edge style comes from the policy. */
	readonly edgeStyle = input<ConsentEdgeStyle | undefined>(undefined);
	/**
	 * @deprecated Ignored on the policies session: set page blocking with
	 * the policy's scroll lock, per region or as the site default.
	 */
	readonly blockUntilChoice = input<boolean | undefined>(undefined);

	/** @internal */
	protected readonly resolvedNoStyle = resolveNoStyle(this.noStyle);
	/** @internal */
	protected readonly resolvedDisableAnimation = computed(
		() => this.disableAnimation() ?? this.#theme.disableAnimation()
	);

	readonly #sessionOwed = computed(() => {
		if (this.#consent.isIabActive()) {
			return false;
		}
		const state = this.#session.state();
		const reopened =
			state.settings !== null && this.#consent.activeUI() === 'dialog';
		return (state.banner !== null && this.showPrompt()) || reopened;
	});

	/** @internal */
	protected readonly options = computed(
		(): PromptSurfaceOptions | null => {
			const state = this.#session.state();
			if (!state.layout) {
				return null;
			}
			const first = state.banner?.footer;
			return {
				actionGroups: first?.actionGroups ?? [],
				container: state.layout,
				disableAnimation: this.resolvedDisableAnimation(),
				legalLinks: this.legalLinks(),
				noStyle: this.resolvedNoStyle(),
				showPrompt: this.showPrompt(),
			};
		},
		{ equal: sameOptions }
	);

	private readonly outlet = viewChild('outlet', { read: ViewContainerRef });
	readonly #owed = signal(untracked(this.#sessionOwed));
	readonly #type = computed(() => this.options()?.container.desktop.type);
	#loading: string | null = null;
	#generation = 0;
	#surface: ComponentRef<PromptSurfaceType> | undefined;

	constructor() {
		const session = this.#session;
		effect(() => {
			session.ignoreHostText('ConsentBanner', {
				acceptButtonText: this.acceptButtonText(),
				customizeButtonText: this.customizeButtonText(),
				description: this.description(),
				dismissButtonText: this.dismissButtonText(),
				heading: this.heading(),
				rejectButtonText: this.rejectButtonText(),
			});
		});
		effect(() => {
			session.setBannerPresentation({
				blockUntilChoice: this.blockUntilChoice(),
				container: this.container(),
				edgeStyle: this.edgeStyle(),
			});
		});
		inject(DestroyRef).onDestroy(() =>
			session.setBannerPresentation(undefined)
		);
		// The banner confirms an opt-out in its settings, as the dialog did:
		// the opt-out confirmation (after a revocation reload, or from a
		// one-click opt-out link) reopens the banner. A standalone
		// `<inth-opt-out-confirmation>` the host mounted still shows it
		// itself; running after render ensures any standalone host has
		// already claimed ownership in its effect.
		afterRenderEffect(() => {
			if (
				this.#consent.optOutConfirmationOpen() &&
				!this.#consent.ɵhasStandaloneOptOutConfirmation()
			) {
				const kernel = this.#consent.kernel();
				untracked(() => {
					showConsentSurface(kernel, 'dialog');
				});
			}
		});
		effect(() => {
			if (this.#sessionOwed()) {
				this.#owed.set(true);
			}
		});
		effect(() => {
			const outlet = this.outlet();
			const type = this.#type();
			const options = this.options();
			this.#consent.snapshot();
			const owedNow = this.#sessionOwed();
			if (this.#owed() && outlet && type && options) {
				untracked(() => {
					void this.#load(outlet, type, owedNow);
				});
			}
		});
	}

	async #load(
		outlet: ViewContainerRef,
		type: ConsentContainer['type'],
		owedNow: boolean
	): Promise<void> {
		if (this.#loading === type) {
			return;
		}
		if (this.#loading === null && this.#generation > 0 && !owedNow) {
			return;
		}
		this.#loading = type;
		this.#generation += 1;
		const generation = this.#generation;
		const done = this.#pendingTasks.add();
		try {
			const [surface, containerModule] = await Promise.all([
				this.#loaders.surface(),
				this.#loaders.container(type),
			]);
			if (generation !== this.#generation) {
				return;
			}
			this.#surface?.destroy();
			const chosen = signal(containerModule);
			this.#surface = outlet.createComponent(surface, {
				bindings: [
					inputBinding('options', this.options),
					inputBinding('containerModule', chosen),
				],
			});
		} catch {
			if (generation === this.#generation) {
				this.#loading = null;
				if (this.#browser) {
					document.getElementById(EARLY_TAP_STYLE_ID)?.remove();
				}
			}
		} finally {
			done();
		}
	}
}
