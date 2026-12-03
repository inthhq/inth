// #region docs:headless-layout
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ConsentBanner, ConsentDialogLink } from '@inth/angular';

import { CustomConsentBanner } from './custom-consent-banner';

@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		ConsentBanner,
		ConsentDialogLink,
		CustomConsentBanner,
		RouterOutlet,
	],
	selector: 'app-root',
	template: `
		<router-outlet />
		<footer>
			<button
				type="button"
				inthConsentDialogLink
			>
				Privacy settings
			</button>
		</footer>
		<!-- Your banner; the stock banner handles Customize and settings. -->
		<app-custom-consent-banner />
		<inth-consent-banner [showPrompt]="false" />
	`,
})
export class App {}
// #endregion docs:headless-layout
