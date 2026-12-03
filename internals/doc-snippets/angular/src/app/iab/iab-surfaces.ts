// #region docs:iab-surfaces
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ConsentBanner } from '@inth/angular';
import { IABConsentBanner, IABConsentDialog } from '@inth/angular/iab';

@Component({
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [ConsentBanner, IABConsentBanner, IABConsentDialog],
	selector: 'app-consent-surfaces',
	template: `
		<!-- Visitors whose policy is not IAB get the standard banner. -->
		<inth-consent-banner />
		<!-- Visitors under an IAB policy get the TCF banner and preference center. -->
		<inth-iab-consent-banner />
		<inth-iab-consent-dialog />
	`,
})
export class ConsentSurfaces {}
// #endregion docs:iab-surfaces
