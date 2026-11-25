/**
 * A contract-2 session story's page: the banner's spot, rendered by the
 * browser from the session, and the dialog trigger a real page carries
 * (`<ConsentDialogLink />`), where focus returns after a choice, as
 * React's session stories render `<ConsentDialogTrigger />`.
 */

import { createMockV2Transport } from '@inth/conformance/fixtures/v2-envelopes';
import type {
	V2Place,
	V2Presentation,
} from '@inth/conformance/fixtures/v2-envelopes';
import { createConsentSession } from '@inth/sdk-core/session';

import { renderAstroStory } from './render-astro-story';

/**
 * A contract-2 session on mocked v2 routes; the surfaces render once it
 * starts. The project config's presentation lays the banner out (each
 * place has its own; `presentation` replaces it), and every word is the
 * pack's.
 */
export const sessionFor = function sessionFor(
	place: V2Place,
	gpc = false,
	presentation?: V2Presentation
) {
	const session = createConsentSession({
		age: place === 'joint' ? { atLeast: 13, below: 16 } : undefined,
		contract: 2,
		cookie: null,
		indexedDB: null,
		locks: null,
		readGpc: () => gpc,
		setTimer: null,
		storage: null,
		transport: createMockV2Transport(place, Date.now, { presentation }),
	});
	void session.start();
	return session;
};

/** The page under the prompt, as the contract-1 container stories have it. */
const DEMO_PAGE = `<main style="font-family:system-ui,sans-serif;line-height:1.6;margin:0 auto;max-width:720px;min-height:160vh;padding:48px 24px">
<h1>Acme Outdoor</h1>
<p>Tents, packs and stoves for every season. Browse the catalogue, read the field guides, or find a store near you.</p>
<p><a href="#catalogue">Catalogue</a> · <a href="#guides">Field guides</a></p>
</main>`;

/**
 * The session's banner and the dialog trigger, with the demo page under
 * them when `page` is set.
 */
export const renderSessionStory = function renderSessionStory(
	session: ReturnType<typeof sessionFor>,
	{ page = false }: { page?: boolean } = {}
): HTMLElement {
	const host = renderAstroStory('consent-banner--session', { session });
	const trigger = document.createElement('button');
	trigger.type = 'button';
	trigger.hidden = true;
	trigger.setAttribute('data-inth-action', 'customize');
	trigger.setAttribute('data-inth-default-label', '');
	trigger.setAttribute('data-inth-dialog', 'preferences');
	trigger.setAttribute('data-inth-surface', 'trigger');
	trigger.setAttribute('data-testid', 'consent-dialog-trigger');
	host.append(trigger);
	if (page) {
		host.insertAdjacentHTML('afterbegin', DEMO_PAGE);
	}
	return host;
};
