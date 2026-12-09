/**
 * The choicemark (https://choicemark.org), as an attribute component on an
 * `<svg>` host: beside "Privacy Choices" links outside California, and on
 * the consent dialog trigger.
 *
 * @packageDocumentation
 * @internal
 */

import { ChangeDetectionStrategy, Component } from '@angular/core';
import { PRIVACY_CHOICES_ICON } from '@inth/sdk/ui/utils';

/**
 * The choicemark, filled with `currentColor`. Decorative next to visible
 * text (`aria-hidden="true"`).
 *
 * @internal
 */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		'[attr.viewBox]': 'glyph.viewBox',
		'aria-hidden': 'true',
		fill: 'currentColor',
		focusable: 'false',
	},
	selector: 'svg[inth-privacy-choices-icon]',
	template: '<svg:path [attr.d]="glyph.d" />',
})
export class PrivacyChoicesIcon {
	/** @internal */
	protected readonly glyph = PRIVACY_CHOICES_ICON;
}
