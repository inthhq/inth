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
import styles from '@inth/sdk/ui/styles/components/branding';
import { resolveBrandingTag } from '@inth/sdk/ui/utils';
import type { BrandingSurface } from '@inth/sdk/ui/utils';

import { ConsentManager } from '../core/consent-manager';
import { ConsentStyles } from '../core/consent-styles';
import { resolveNoStyle } from '../core/no-style-scope';
import { BrandMarkIcon } from './brand-mark-icon';

/**
 * The "Consent by" attribution link. The host is the `<a>`; render it only
 * when `ConsentManager.branding() !== 'none'`. Only the Inth backend hides
 * it (`branding: 'none'`); no input, theme slot or `noStyle` reaches it.
 *
 * @example
 * ```html
 * @if (showBranding()) {
 *   <a inth-branding [surface]="'banner'"></a>
 * }
 * ```
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		'[attr.aria-label]': 'ariaLabel()',
		'[attr.href]': 'tag()?.href',
		'[class]': 'className()',
	},
	imports: [BrandMarkIcon],
	selector: 'a[inth-branding]',
	// No `dir` on the host: the copy follows the page direction and only
	// the wordmark is pinned to LTR.
	template: `@if (tag(); as tag) {
		<span [class]="tag.classes.content">
			<span [class]="tag.classes.copy">
				<span [class]="tag.classes.text">{{
					translations().common.securedBy
				}}</span>
			</span>
			<span
				dir="ltr"
				[class]="tag.classes.wordmark"
			>
				@if (tag.brand === 'inth') {
					<svg
						inth-brand-mark-icon
						[mark]="'inth'"
					></svg>
				} @else {
					<span [class]="tag.classes.mark">
						<svg
							inth-brand-mark-icon
							[mark]="'c15t'"
						></svg>
					</span>
					<span [class]="tag.classes.label">c15t</span>
				}
			</span>
		</span>
	}`,
})
export class Branding {
	readonly #consent = inject(ConsentManager);
	readonly #styles = inject(ConsentStyles, { optional: true });
	readonly #noStyle = resolveNoStyle(signal<boolean | undefined>(undefined));

	/** The surface the tag sits on. */
	readonly surface = input.required<BrandingSurface>();

	/** @internal */
	protected readonly translations = this.#consent.copy;

	readonly #hostname = signal('');
	/** @internal */
	protected readonly tag = computed(() =>
		resolveBrandingTag({
			branding: this.#consent.branding(),
			hostname: this.#hostname(),
			styles,
			surface: this.surface(),
		})
	);

	/** @internal */
	protected readonly className = computed(() => this.tag()?.classes.root ?? '');
	/** @internal */
	protected readonly ariaLabel = computed(() => {
		const tag = this.tag();
		if (!tag) {
			return null;
		}
		return `${this.translations().common.securedBy} ${tag.brand === 'inth' ? 'Inth' : 'c15t'}`;
	});

	constructor() {
		effect(() => {
			if (this.#noStyle() && this.tag() !== null) {
				this.#styles?.ensureBranding();
			}
		});
		afterNextRender(() => {
			this.#hostname.set(window.location.hostname);
		});
	}
}
