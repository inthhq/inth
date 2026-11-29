import { ConsentWidget, PrivacyChoicesLink } from '@inth/react';
import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

import { beaconPath, embedSrc } from './consent';
import type { Sandbox } from './consent';
import { serviceInfo } from './model/catalogue';
import type { DemoResource } from './model/catalogue';
import { Button, Code, Disclosure, Panel, StateBadge, TableWrap } from './ui';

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

const useLoaded = function useLoaded(service: string): string | undefined {
	const [loaded, setLoaded] = useState(window.__sandboxDemo?.loaded[service]);
	useEffect(() => {
		const update = () => setLoaded(window.__sandboxDemo?.loaded[service]);
		window.addEventListener('sandbox-demo', update);
		update();
		return () => window.removeEventListener('sandbox-demo', update);
	}, [service]);
	return loaded;
};

const ScriptStatus = ({ service }: { service: string }) => {
	const loaded = useLoaded(service);
	return (
		<StateBadge
			open={Boolean(loaded)}
			testId={`demo-script-${service}`}
		>
			{loaded ? `ran ${loaded.slice(11, 19)}` : 'not loaded'}
		</StateBadge>
	);
};

const Embed = ({ service }: { service: string }) => {
	const iframe = useRef<HTMLIFrameElement>(null);
	const src = useIframeSrc(iframe);
	return (
		<div className="grid gap-1.5">
			<iframe
				className="border-stroke-soft-200 bg-bg-weak-50 block h-24 w-full rounded-lg border"
				data-inth-service={service}
				data-src={embedSrc(service)}
				ref={iframe}
				sandbox="allow-scripts"
				title={`${service} embed`}
			/>
			<StateBadge
				open={Boolean(src)}
				testId={`demo-iframe-${service}`}
			>
				{src ? 'loaded' : 'held: the iframe blocker kept its src'}
			</StateBadge>
		</div>
	);
};

const send = async function send(path: string): Promise<string> {
	try {
		const response = await fetch(path, { cache: 'no-store', method: 'POST' });
		return response.status === 451
			? 'blocked (HTTP 451 from the network blocker)'
			: `sent (HTTP ${response.status})`;
	} catch (error) {
		return `blocked (${error instanceof Error ? error.message : String(error)})`;
	}
};

const Beacon = ({
	service,
	resource,
}: {
	service: string;
	resource: DemoResource & { kind: 'beacon' };
}) => {
	const [status, setStatus] = useState('not sent yet');
	const path = beaconPath(service, resource.operation);
	const testId = `demo-beacon-${resource.operation ? `${service}--${resource.operation}` : service}`;
	let open: boolean | null = null;
	if (status.startsWith('sent')) {
		open = true;
	} else if (status.startsWith('blocked')) {
		open = false;
	}
	return (
		<div className="flex flex-wrap items-center gap-2">
			<Button
				data-testid={`${testId}-send`}
				mode="stroke"
				onClick={async () => setStatus(await send(path))}
				size="xs"
				variant="neutral"
			>
				{resource.label}
			</Button>
			<StateBadge
				open={open}
				testId={testId}
			>
				{status}
			</StateBadge>
		</div>
	);
};

export const SitePreview = ({ sandbox }: { sandbox: Sandbox }) => {
	const { settings } = sandbox;
	const services = settings.keys.filter((k) => !k.includes('/'));
	const place =
		settings.scenario.places.find((p) => p.territory === settings.place)
			?.label ?? settings.place;
	return (
		<Panel
			description={`A stand-in page for a visitor in ${place}: each service's tag, embed or network call, gated by the runtime.`}
			testId="site-preview"
			title="Acme Outdoor"
		>
			{services.length === 0 ? (
				<p className="text-text-sub-600 text-xs">
					No optional services on this site.
				</p>
			) : (
				<TableWrap>
					<thead>
						<tr className="text-text-sub-600 border-b border-(--rule)">
							<th className="px-2 py-2 font-medium">Service</th>
							<th className="px-2 py-2 font-medium">
								Its resource on this page
							</th>
						</tr>
					</thead>
					<tbody>
						{services.map((id) => {
							const info = serviceInfo(id);
							if (!info) {
								return null;
							}
							return (
								<tr
									className="border-t border-(--rule)"
									key={id}
								>
									<td className="px-2 py-2.5 align-top">
										<div className="font-medium">{info.label}</div>
										<Code>{id}</Code>
									</td>
									<td className="grid gap-2 px-2 py-2.5">
										{info.resources.map((resource) => {
											if (resource.kind === 'script') {
												return (
													<div
														className="flex flex-wrap items-center gap-2"
														key="script"
													>
														<span className="text-text-sub-600">
															{resource.label}
														</span>
														<ScriptStatus service={id} />
													</div>
												);
											}
											if (resource.kind === 'iframe') {
												return (
													<Embed
														key="iframe"
														service={id}
													/>
												);
											}
											if (
												resource.operation &&
												!settings.keys.includes(`${id}/${resource.operation}`)
											) {
												return null;
											}
											return (
												<Beacon
													key={`beacon-${resource.operation ?? ''}`}
													resource={resource}
													service={id}
												/>
											);
										})}
									</td>
								</tr>
							);
						})}
					</tbody>
				</TableWrap>
			)}
			<Disclosure label="The site's privacy settings page (ConsentWidget)">
				<ConsentWidget />
			</Disclosure>
			<footer className="flex items-center gap-2 border-t border-(--rule) pt-3">
				<span className="text-text-sub-600 text-xs">Site footer:</span>
				<PrivacyChoicesLink />
			</footer>
		</Panel>
	);
};
