import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ConsentBanner, PrivacyChoicesLink } from '@inth/angular';

@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [ConsentBanner, PrivacyChoicesLink],
	selector: 'app-root',
	template: `
		<main>
			<h1>inth on Angular 21</h1>
			<p>Zone.js with incremental hydration.</p>
		</main>
		<footer>
			@defer (hydrate on interaction) {
				<inth-privacy-choices-link />
			}
		</footer>
		<inth-consent-banner />
	`,
})
// oxlint-disable-next-line typescript/no-extraneous-class -- An Angular component is a decorated class.
export class App {}
