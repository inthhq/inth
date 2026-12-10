import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	input,
	signal,
} from '@angular/core';
import { classes as tagClasses } from '@inth/sdk/ui/styles/sheets/branding';
import { brandingTagHiddenText, resolveBrandingTag } from '@inth/sdk/ui/utils';

import { ConsentManager } from '../core/consent-manager';
import { ConsentStyles } from '../core/consent-styles';
import { BrandMarkIcon } from './brand-mark-icon';

/**
 * The floating "Consent by [INTH]" tag, with the prompt's markup and
 * classes. The classes come from the branding sheet, not the prompt's
 * `consent-surface` map, which only the deferred prompt may import. The host is the `<a>`; render it only when
 * `ConsentManager.branding() !== 'none'`. Only the Inth backend hides it
 * (`branding: 'none'`); no input, theme slot or `noStyle` reaches it.
 *
 * @example
 * ```html
 * @if (showBranding()) {
 *   <a inth-branding [placement]="widgetTagClass"></a>
 * }
 * ```
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		'[attr.href]': 'tag()?.href',
		'[class]': 'className()',
		rel: 'noreferrer',
		target: '_blank',
	},
	imports: [BrandMarkIcon],
	selector: 'a[inth-branding]',
	template: `@if (tag(); as tag) {
		<span>{{ translations().common.securedBy }}</span><svg
			inth-brand-mark-icon
			[mark]="tag.brand"
			[attr.class]="tagClasses.tagMark"
		></svg
		><span [attr.class]="tagClasses.visuallyHidden">{{
			tagHiddenText(tag.brand, translations().common.opensInNewTab)
		}}</span>
	}`,
})
export class Branding {
	readonly #consent = inject(ConsentManager);
	readonly #styles = inject(ConsentStyles, { optional: true });

	/** The surface's own class, which places the tag. */
	readonly placement = input<string>();

	/** @internal */
	protected readonly tagClasses = tagClasses;
	/** @internal */
	protected readonly tagHiddenText = brandingTagHiddenText;
	/** @internal */
	protected readonly translations = this.#consent.copy;

	readonly #hostname = signal('');
	/** @internal */
	protected readonly tag = computed(() =>
		resolveBrandingTag({
			branding: this.#consent.branding(),
			hostname: this.#hostname(),
		})
	);

	/** @internal */
	protected readonly className = computed(() =>
		this.tag()
			? [tagClasses.tag, this.placement()].filter(Boolean).join(' ')
			: ''
	);

	constructor() {
		// The tag's rules ride in the branding sheet, which no surface sheet
		// carries, so the tag inserts it under `noStyle` and without.
		effect(() => {
			if (this.tag() !== null) {
				this.#styles?.ensureBranding();
			}
		});
		afterNextRender(() => {
			this.#hostname.set(window.location.hostname);
		});
	}
}
