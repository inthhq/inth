import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ConsentBanner, ConsentDialogLink } from '@inth/angular';

import { ExamplePage } from './example-page';

/** The page with the stock banner. */
@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [ConsentBanner, ConsentDialogLink, ExamplePage],
	selector: 'app-home-page',
	template: `
		<app-example-page />
		<footer>
			<button
				type="button"
				inthConsentDialogLink
			>
				Privacy settings
			</button>
		</footer>
		<inth-consent-banner />
	`,
})
export class HomePage {}
