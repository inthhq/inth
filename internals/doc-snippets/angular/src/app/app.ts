// #region docs:app-component
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ConsentBanner, PrivacyChoicesLink } from '@inth/angular';

@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [ConsentBanner, PrivacyChoicesLink, RouterOutlet],
	selector: 'app-root',
	template: `
		<router-outlet />
		<footer>
			<inth-privacy-choices-link />
		</footer>
		<inth-consent-banner />
	`,
})
export class App {}
// #endregion docs:app-component
