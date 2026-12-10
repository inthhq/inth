import { ConsentWidget } from '@inth/react';

import { mountDemo } from './demo';

// Pigeonpost's privacy page with the preference center inline. The banner is
// left out so the widget stays in view; a real site keeps ConsentBanner
// mounted as well.
mountDemo(() => null, {
	page: {
		aside: null,
		intro: (
			<>
				<h1>Privacy</h1>
				<p>Choose which optional categories Pigeonpost may use.</p>
				<section aria-labelledby="cookie-preferences">
					<h2
						id="cookie-preferences"
						className="pp-section-title"
					>
						Cookie preferences
					</h2>
					<ConsentWidget />
				</section>
			</>
		),
	},
});
