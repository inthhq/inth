import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
} from '@angular/core';
import type { ɵLegalLinkSelection as LegalLinkSelection } from '@inth/angular';
import { ConsentBanner } from '@inth/angular';
import { ConsentDialogTrigger } from '@inth/angular/consent-dialog-trigger';
import type { ConsentDialogTriggerOptions } from '@inth/angular/consent-dialog-trigger';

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
	host: { style: 'display: contents' },
	imports: [ConsentBanner, ConsentDialogTrigger],
	selector: 'inth-provider',
	template: `<inth-consent-banner
			[noStyle]="noStyle()"
			[disableAnimation]="disableAnimation()"
			[legalLinks]="legalLinks()"
			[showPrompt]="showPrompt()"
		/>
		@if (triggerOptions(); as trigger) {
			@defer (on immediate) {
				<inth-consent-dialog-trigger
					[defaultPosition]="trigger.defaultPosition ?? 'bottom-right'"
					[persistPosition]="trigger.persistPosition ?? true"
					[showWhen]="trigger.showWhen ?? 'always'"
					[size]="trigger.size ?? 'md'"
					[label]="trigger.label"
					[noStyle]="trigger.noStyle ?? noStyle()"
					[rootClass]="trigger.rootClass"
				/>
			}
		}
		<ng-content />`,
})
export class InthProvider {
	/** Drop the stock classes. Defaults to `provideInth()`'s `noStyle`. */
	readonly noStyle = input<boolean | undefined>(undefined);
	/** Skip enter and exit motion. Defaults to `provideInth()`'s setting. */
	readonly disableAnimation = input<boolean | undefined>(undefined);
	/** Which of the legal links from `provideInth()` the banner shows. */
	readonly legalLinks = input<LegalLinkSelection | undefined>(undefined);
	/** Show the first layer when a choice is owed. Set `false` to show only when reopened. */
	readonly showPrompt = input(true);
	/**
	 * Render an `<inth-consent-dialog-trigger>` with the banner. Pass an
	 * object to set the trigger's inputs.
	 */
	readonly showTrigger = input<boolean | ConsentDialogTriggerOptions>(false);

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
}
