import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { STROKE_HOST } from './stroke-host';

/** A chevron pointing right, rotated down via CSS when `expanded`. @internal */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		...STROKE_HOST,
		'[attr.data-open]': 'expanded() ? "true" : "false"',
		'aria-hidden': 'true',
		height: '14',
		'stroke-linecap': 'round',
		'stroke-linejoin': 'round',
		width: '14',
	},
	selector: 'svg[inth-chevron-right-icon]',
	template: `<svg:path d="m9 18 6-6-6-6" />`,
})
export class ChevronRightIcon {
	/** Point the chevron down instead of right. */
	readonly expanded = input(false);
}
