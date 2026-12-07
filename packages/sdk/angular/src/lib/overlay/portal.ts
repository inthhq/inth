import { isPlatformBrowser } from '@angular/common';
import {
	afterNextRender,
	DestroyRef,
	Directive,
	DOCUMENT,
	effect,
	ElementRef,
	inject,
	input,
	isDevMode,
	PLATFORM_ID,
	Renderer2,
	signal,
} from '@angular/core';

/**
 * Moves the host element to another container, `<body>` by default, so an
 * overlay escapes its ancestors' stacking and overflow.
 *
 * On the server, and until the first browser render, the element stays in
 * place, so hydration finds the server's markup where it rendered it. It
 * moves after the first render and is removed with its view.
 *
 * @example
 * ```html
 * <div inthPortal class="banner">…</div>
 * <div inthPortal="#overlays">…</div>
 * ```
 */
@Directive({ selector: '[inthPortal]' })
export class Portal {
	/** The target element or a selector for it. A bare attribute means `<body>`. */
	readonly inthPortal = input<HTMLElement | string>('');

	constructor() {
		if (!isPlatformBrowser(inject(PLATFORM_ID))) {
			return;
		}
		const document = inject(DOCUMENT);
		const renderer = inject(Renderer2);
		const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
		const rendered = signal(false);

		afterNextRender(() => rendered.set(true));

		effect(() => {
			if (!rendered()) {
				return;
			}
			const target = this.inthPortal();
			let element: HTMLElement | null = null;
			if (typeof target !== 'string') {
				element = target;
			} else if (target === '') {
				element = document.body;
			} else {
				element = document.querySelector<HTMLElement>(target);
			}
			if (!element) {
				if (isDevMode()) {
					console.warn(
						`[inth/portal] Target element not found: ${String(target)}`
					);
				}
				return;
			}
			if (host.parentNode !== element) {
				const active =
					document.activeElement instanceof HTMLElement &&
					host.contains(document.activeElement)
						? document.activeElement
						: null;
				renderer.appendChild(element, host);
				active?.focus({ preventScroll: true });
			}
		});

		inject(DestroyRef).onDestroy(() => {
			// The view removes the host from where Angular put it; a moved host
			// is elsewhere, so remove it here.
			host.remove();
		});
	}
}
