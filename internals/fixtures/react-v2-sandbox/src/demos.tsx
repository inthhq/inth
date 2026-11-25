import { hasIn } from '@inth/sdk/engine';
import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

import { DEMO_BEACON_PATH } from './consent';
import type { Sandbox } from './consent';

declare global {
	interface Window {
		__sandboxDemo?: { posthog?: string };
	}
}

const useScriptLoaded = function useScriptLoaded(): string | undefined {
	const [loaded, setLoaded] = useState(window.__sandboxDemo?.posthog);
	useEffect(() => {
		const update = () => setLoaded(window.__sandboxDemo?.posthog);
		window.addEventListener('sandbox-demo', update);
		// The script may have run between the first render and this effect.
		update();
		return () => window.removeEventListener('sandbox-demo', update);
	}, []);
	return loaded;
};

/** The iframe's live `src`, which the iframe blocker sets and removes. */
const useIframeSrc = function useIframeSrc(
	iframe: RefObject<HTMLIFrameElement | null>
): string | null {
	const [src, setSrc] = useState<string | null>(null);
	useEffect(() => {
		const element = iframe.current;
		if (!element) {
			return;
		}
		const read = () => setSrc(element.getAttribute('src'));
		read();
		const observer = new MutationObserver(read);
		observer.observe(element, { attributeFilter: ['src'] });
		return () => observer.disconnect();
	}, [iframe]);
	return src;
};

const sendBeacon = async function sendBeacon(): Promise<string> {
	try {
		const response = await fetch(DEMO_BEACON_PATH, { cache: 'no-store' });
		// The network blocker answers a blocked fetch itself, with 451.
		return response.status === 451
			? 'blocked (HTTP 451 from the network blocker)'
			: `sent (HTTP ${response.status})`;
	} catch (error) {
		return `blocked (${error instanceof Error ? error.message : String(error)})`;
	}
};

/** Sends the beacon on mount and again whenever the crm gate flips. */
const useBeacon = function useBeacon(
	sandbox: Sandbox
): [string, () => Promise<void>] {
	const [beacon, setBeacon] = useState('not sent yet');
	const send = async () => {
		setBeacon(await sendBeacon());
	};
	useEffect(() => {
		const { kernel } = sandbox;
		let open: boolean | null = null;
		const check = async () => {
			const next = hasIn(kernel.getSnapshot(), { service: 'crm' });
			if (next !== open) {
				open = next;
				setBeacon(await sendBeacon());
			}
		};
		void check();
		return kernel.subscribe(() => {
			void check();
		});
	}, [sandbox]);
	return [beacon, send];
};

export const Demos = ({ sandbox }: { sandbox: Sandbox }) => {
	const scriptLoaded = useScriptLoaded();
	const iframe = useRef<HTMLIFrameElement>(null);
	const iframeSrc = useIframeSrc(iframe);
	const [beacon, sendAgain] = useBeacon(sandbox);

	return (
		<section>
			<h2>Gated resources</h2>
			<table>
				<tbody>
					<tr>
						<th scope="row">Script (service posthog)</th>
						<td data-testid="demo-script">
							{scriptLoaded ? `loaded at ${scriptLoaded}` : 'blocked'}
						</td>
					</tr>
					<tr>
						<th scope="row">Iframe (service google-ads)</th>
						<td data-testid="demo-iframe">
							{iframeSrc ? `loaded ${iframeSrc}` : 'blocked'}
						</td>
					</tr>
					<tr>
						<th scope="row">Network call (service crm)</th>
						<td data-testid="demo-beacon">
							{beacon}{' '}
							<button
								onClick={sendAgain}
								type="button"
							>
								Send again
							</button>
						</td>
					</tr>
				</tbody>
			</table>
			<iframe
				data-inth-service="google-ads"
				data-src="/demo/embed.html"
				height={60}
				ref={iframe}
				sandbox=""
				title="Google Ads embed"
				width="100%"
			/>
		</section>
	);
};
