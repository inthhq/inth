import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ConsentBanner, PrivacyChoicesLink } from '@inth/angular';

@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [ConsentBanner, PrivacyChoicesLink],
	selector: 'app-root',
	template: `
		<main>
			<h1>inth on Angular 20</h1>
			<p>The oldest Angular version &#64;inth/angular supports.</p>
		</main>
		<footer>
			<inth-privacy-choices-link />
		</footer>
		<inth-consent-banner />
	`,
})
// oxlint-disable-next-line typescript/no-extraneous-class -- An Angular component is a decorated class.
export class App {}
