import { isPlatformBrowser } from '@angular/common';
import {
	computed,
	DestroyRef,
	DOCUMENT,
	effect,
	inject,
	Injectable,
	isDevMode,
	PLATFORM_ID,
	signal,
} from '@angular/core';
import type { Signal } from '@angular/core';
import type { LegalLinks } from '@inth/sdk/engine';
import {
	generatePolicyAppearanceCSS,
	removePolicyAppearanceStyle,
	syncPolicyAppearanceStyle,
	warnOnUnappliedThemeTokens,
} from '@inth/sdk/ui/theme';
import type { PolicyAppearance, Theme, UIOptions } from '@inth/sdk/ui/theme';
import {
	prefersReducedMotion,
	setupColorScheme,
	subscribeReducedMotion,
} from '@inth/sdk/ui/utils';

import { ConsentManager } from './consent-manager';
import type { DialogPreload } from './warm-dialog';

/**
 * The provider's theme and UI options, as signals, for the stock surfaces
 * and for custom ones that want to follow them.
 *
 * Provided by `provideInth()`. It also applies `colorScheme`: unset mirrors
 * a `dark` class on `<html>` as `inth-dark`; `null` leaves the class to the
 * site.
 */
@Injectable()
export class ConsentTheme {
	readonly #consent = inject(ConsentManager);
	readonly #prefersReducedMotion = signal(false);

	/** The theme, with the assigned experiment arm's theme merged over it. */
	readonly theme: Signal<Theme | undefined> = this.#consent.theme;
	/** Drop every stock class. */
	readonly noStyle: Signal<boolean> = computed(
		() => this.#consent.options().noStyle ?? false
	);
	/**
	 * Skip enter and exit motion. Follows `prefers-reduced-motion` unless
	 * the provider set `disableAnimation`.
	 */
	readonly disableAnimation: Signal<boolean> = computed(
		() =>
			this.#consent.options().disableAnimation ?? this.#prefersReducedMotion()
	);
	/**
	 * Lock page scrolling while a modal surface other than the stock banner
	 * and dialog is open: the IAB banner and dialog, and the opt-out and
	 * opt-in confirmations. The stock banner blocks only with
	 * `presentation.prompt.blockUntilChoice` (or a policy that requires it);
	 * the stock dialog always blocks.
	 */
	readonly scrollLock: Signal<boolean | undefined> = computed(
		() => this.#consent.options().scrollLock
	);
	/**
	 * Trap focus in a modal surface other than the stock banner and dialog:
	 * the IAB banner and dialog, and the opt-out and opt-in confirmations.
	 * The stock banner traps focus only when it blocks (`blockUntilChoice`);
	 * the stock dialog always does.
	 */
	readonly trapFocus: Signal<boolean | undefined> = computed(
		() => this.#consent.options().trapFocus
	);
	/** The provider's `colorScheme` option. */
	readonly colorScheme: Signal<UIOptions['colorScheme']> = computed(
		() => this.#consent.options().colorScheme
	);
	/** Links rendered in the banner and preference-center footers. */
	readonly legalLinks: Signal<LegalLinks | undefined> = computed(
		() => this.#consent.options().legalLinks
	);
	/** When the consent dialog starts loading before its first open. */
	readonly preloadDialog: Signal<DialogPreload | undefined> = computed(
		() => this.#consent.options().preloadDialog
	);
	/** `false` when the app imports `styles.css` itself. */
	readonly styles: Signal<boolean | undefined> = computed(
		() => this.#consent.options().styles
	);
	/** CSP nonce for the `<style>` elements the surfaces add. */
	readonly nonce: Signal<string | undefined> = computed(
		() => this.#consent.options().nonce
	);

	constructor() {
		const document = inject(DOCUMENT);
		const destroyRef = inject(DestroyRef);
		const isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

		const syncAppearance = () => {
			const appearance = this.#consent.policy?.()?.appearance as
				| PolicyAppearance
				| undefined;
			const css = this.noStyle()
				? ''
				: generatePolicyAppearanceCSS(appearance, this.colorScheme());
			syncPolicyAppearanceStyle(document, css, this.nonce());
		};
		// Apply synchronously for SSR first paint, then follow live policy updates.
		syncAppearance();
		effect(syncAppearance);

		if (!isBrowser) {
			return;
		}
		destroyRef.onDestroy(() => {
			removePolicyAppearanceStyle(document);
		});
		this.#prefersReducedMotion.set(prefersReducedMotion());
		destroyRef.onDestroy(
			subscribeReducedMotion((reduced) =>
				this.#prefersReducedMotion.set(reduced)
			)
		);

		effect((onCleanup) => {
			onCleanup(setupColorScheme(this.colorScheme()));
		});

		if (isDevMode()) {
			effect(() => {
				warnOnUnappliedThemeTokens(
					this.theme(),
					document,
					'Put the --inth-* variables, or the CSS from generateThemeCSS(theme), in your stylesheet and drop the tokens from `theme`.'
				);
			});
		}
	}
}
