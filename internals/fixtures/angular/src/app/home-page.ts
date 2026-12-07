import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ConsentBanner, PrivacyChoicesLink } from '@inth/angular';

import { ExamplePage } from './example-page';

/** The page with the stock banner. */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [ConsentBanner, ExamplePage, PrivacyChoicesLink],
	selector: 'app-home-page',
	template: `
		<app-example-page />
		<footer>
			<inth-privacy-choices-link />
		</footer>
		<inth-consent-banner />
	`,
})
export class HomePage {}
