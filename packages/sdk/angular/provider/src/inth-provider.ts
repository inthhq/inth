import {
	booleanAttribute,
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
} from '@angular/core';
import type { ɵLegalLinkSelection as LegalLinkSelection } from '@inth/angular';
import {
	ConsentBanner,
	ɵoptionalBooleanAttribute as optionalBooleanAttribute,
} from '@inth/angular';
import { ConsentBannerTrigger } from '@inth/angular/consent-banner-trigger';
import type { ConsentBannerTriggerOptions } from '@inth/angular/consent-banner-trigger';

/**
 * The stock consent UI in one tag: the cookie banner, which also reopens
 * with settings open when a link or trigger asks for privacy choices, and
 * an optional floating trigger.
 *
 * Content placed inside the tag renders after the consent surfaces.
 *
 * @example
 * ```html
 * <inth-provider [legalLinks]="['privacyPolicy']">
 *   <router-outlet />
 * </inth-provider>
 * ```
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	// Wrapped around an app, the tag adds no box, so a flex or grid root
	// lays out the app's elements as before.
	host: { '[style.display]': "'contents'" },
	imports: [ConsentBanner, ConsentBannerTrigger],
	selector: 'inth-provider',
	template: `<inth-consent-banner
			[noStyle]="noStyle()"
			[disableAnimation]="disableAnimation()"
			[legalLinks]="legalLinks()"
			[showPrompt]="showPrompt()"
		/>
		@if (triggerOptions(); as trigger) {
			@defer (on immediate) {
				<inth-consent-banner-trigger
					[defaultPosition]="trigger.defaultPosition ?? 'bottom-right'"
					[persistPosition]="trigger.persistPosition ?? true"
					[showWhen]="trigger.showWhen ?? 'always'"
					[size]="trigger.size ?? 'md'"
					[icon]="trigger.icon ?? 'privacy-choices'"
					[noStyle]="trigger.noStyle ?? noStyle()"
					[rootClass]="trigger.rootClass"
				/>
			}
		}
		<ng-content />`,
})
export class InthProvider {
	/** Drop the stock classes. Defaults to `provideInth()`'s `noStyle`. */
	readonly noStyle = input<boolean | undefined, unknown>(undefined, {
		transform: optionalBooleanAttribute,
	});
	/** Skip enter and exit motion. Defaults to `provideInth()`'s setting. */
	readonly disableAnimation = input<boolean | undefined, unknown>(undefined, {
		transform: optionalBooleanAttribute,
	});
	/** Which of the legal links from `provideInth()` the banner shows. */
	readonly legalLinks = input<LegalLinkSelection | undefined>(undefined);
	/** Show the first layer when a choice is owed. Set `false` to show only when reopened. */
	readonly showPrompt = input(true, { transform: booleanAttribute });
	/**
	 * Render an `<inth-consent-banner-trigger>` with the banner. Pass an
	 * object to set the trigger's inputs. A bare `showTrigger` attribute
	 * counts as `true`.
	 */
	readonly showTrigger = input<boolean | ConsentBannerTriggerOptions, unknown>(
		false,
		{
			transform: (value: unknown): boolean | ConsentBannerTriggerOptions =>
				typeof value === 'object' && value !== null
					? (value as ConsentBannerTriggerOptions)
					: booleanAttribute(value),
		}
	);

	/** @internal */
	protected readonly triggerOptions = computed(
		(): ConsentBannerTriggerOptions | null => {
			const trigger = this.showTrigger();
			if (trigger === true) {
				return {};
			}
			return trigger === false ? null : trigger;
		}
	);
}
