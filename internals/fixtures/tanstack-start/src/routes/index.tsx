import {
	useActiveUI,
	useConsent,
	useConsents,
	useLocation,
	useModel,
	useSetActiveUI,
} from '@inth/tanstack-start';
import {
	useConsentSession,
	useFirstLayer,
} from '@inth/tanstack-start/headless';
import { createFileRoute } from '@tanstack/react-router';

import { IabSurfaces } from '../demo/iab-surfaces';

import homeCss from '../demo/home.css?url';

const HomePage = () => {
	const activeUI = useActiveUI();
	const consents = useConsents();
	const location = useLocation();
	const marketingAllowed = useConsent('marketing');
	const model = useModel();
	const session = useConsentSession();
	const firstLayer = useFirstLayer();
	const setActiveUI = useSetActiveUI();

	const granted = Object.entries(consents)
		.filter(([, allowed]) => allowed)
		.map(([category]) => category);

	return (
		<main className="page">
			<IabSurfaces cmpId={10} />
			<h1>Inth × TanStack Start</h1>
			<a href="/consent-example">Consent example</a>
			<p>
				Consent management with the banner server-rendered into the first HTML
				(zero CLS) and consent resolved from a CDN-cacheable manifest, with no
				consent-backend round trip on the request path.
			</p>

			<section className="card">
				<h2>Live consent state</h2>
				<dl>
					<dt>Active surface</dt>
					<dd>
						<code data-testid="active-ui">{activeUI ?? 'none'}</code>
					</dd>
					<dt>Permitted categories</dt>
					<dd>
						<code data-testid="granted">{granted.join(', ') || '—'}</code>
					</dd>
					<dt>Marketing allowed</dt>
					<dd>
						<code data-testid="marketing">{String(marketingAllowed)}</code>
					</dd>
					<dt>Resolved location</dt>
					<dd>
						<code data-testid="location">
							{location?.countryCode ?? 'unknown'}
							{location?.regionCode ? ` / ${location.regionCode}` : ''}
						</code>
					</dd>
					<dt>Policy</dt>
					<dd>
						<code data-testid="policy-id">
							{session?.view?.policy.hash ?? 'pending'}
						</code>
					</dd>
					<dt>Policy model</dt>
					<dd>
						<code data-testid="model">{model ?? '—'}</code>
					</dd>
					<dt>Consent surface</dt>
					<dd>
						<code data-testid="ui-mode">{firstLayer}</code>
					</dd>
				</dl>
			</section>

			<section className="card">
				<h2>Region preview</h2>
				<p className="hint">
					Override the resolved location with a query parameter. The policy pack
					above is re-resolved from the manifest on the server, so two of these
					legitimately render no banner at all.
				</p>
				<ul className="regions">
					<li>
						<a href="/">Auto-detect</a> — your real location
					</li>
					<li>
						<a href="/?country=DE">?country=DE</a> — GDPR, IAB TCF banner
					</li>
					<li>
						<a href="/?country=US&region=CA">?country=US&amp;region=CA</a> —
						CCPA, opt-out, no banner
					</li>
					<li>
						<a href="/?country=GB">?country=GB</a> — UK GDPR, standard opt-in
						banner
					</li>
					<li>
						<a href="/?country=JP">?country=JP</a> — world fallback, no banner
					</li>
				</ul>
			</section>

			<section className="card">
				<h2>Controls</h2>
				<button
					type="button"
					onClick={() => setActiveUI('banner')}
				>
					Reopen banner
				</button>
				<button
					type="button"
					data-testid="open-dialog"
					onClick={() => setActiveUI('dialog')}
				>
					Open preferences
				</button>
			</section>
		</main>
	);
};

export const Route = createFileRoute('/')({
	component: HomePage,
	head: () => ({
		links: [{ href: homeCss, rel: 'stylesheet' }],
	}),
});
