/**
 * The customer's site inside the preview frame: a shop page exercising every
 * stock SDK surface — ConsentBanner (or IABProvider + IABConsentBanner +
 * IABConsentDialog in IAB TCF mode), ConsentGate, OptOutConfirmation,
 * PrivacyChoicesLink, ConsentBannerTrigger, and RTL/multi-language wording.
 */
import {
	ConsentBanner,
	ConsentBannerTrigger,
	ConsentGate,
	ConsentTheme,
	InthProvider,
	OptOutConfirmation,
	PrivacyChoicesLink,
} from '@inth/react';
import {
	ConsentSessionProvider,
	useSessionSurface,
} from '@inth/react/headless';
import {
	IABConsentBanner,
	IABConsentDialog,
	IABProvider,
} from '@inth/react/iab';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { beaconPath, embedSrc } from '../consent';
import type { Sandbox } from '../consent';
import { designById } from '../designs/registry';
import type { PreviewState } from '../designs/registry';
import { blocksPage } from '../layout';
import { isRtlLanguage } from '../model/languages';
import { SANDBOX_GVL } from '../model/mock-gvl';
import type { HostMessage } from '../navigation';
import { usePinnedLinksBottom, useSdkComponents } from '../sdk-fit';
import { useSandboxTick } from '../use-sandbox-tick';

const PRODUCTS = [
	'Alpine 2P tent',
	'Ridge 45L pack',
	'Ember stove',
	'Trail kit',
] as const;

const VideoGate = () => (
	<section className="grid gap-3">
		<div className="flex flex-wrap items-baseline justify-between gap-2">
			<h2 className="text-lg font-medium">Watch: pitching the Alpine 2P</h2>
			<span
				className="text-text-sub-600 font-mono text-xs"
				dir="ltr"
			>
				&lt;ConsentGate category=&quot;functionality&quot;&gt;
			</span>
		</div>
		<ConsentGate category="functionality">
			<div className="border-stroke-soft-200 bg-bg-weak-50 relative aspect-video overflow-hidden rounded-xl border">
				<iframe
					className="absolute inset-0 size-full"
					data-testid="site-video"
					sandbox="allow-scripts"
					src={embedSrc('youtube')}
					title="Pitching the Alpine 2P (YouTube)"
				/>
			</div>
		</ConsentGate>
	</section>
);

const MarketingPromoGate = () => (
	<section className="grid gap-3">
		<div className="flex flex-wrap items-baseline justify-between gap-2">
			<h2 className="text-lg font-medium">Personalized gear recommendations</h2>
			<span
				className="text-text-sub-600 font-mono text-xs"
				dir="ltr"
			>
				&lt;ConsentGate category=&quot;marketing&quot;&gt;
			</span>
		</div>
		<ConsentGate category="marketing">
			<div
				className="border-stroke-soft-200 bg-bg-weak-50 grid gap-2 rounded-xl border p-5"
				data-testid="site-marketing-promo"
			>
				<span className="text-text-sub-600 text-xs tracking-wider uppercase">
					Sponsored · Personalized
				</span>
				<p className="font-medium">
					20% off Ultralight Down Sleeping Bag — matched to your trail browsing
				</p>
				<p className="text-text-sub-600 text-sm">
					This block only renders once marketing consent is granted.
				</p>
			</div>
		</ConsentGate>
	</section>
);

const Newsletter = () => {
	const [status, setStatus] = useState<string | null>(null);
	return (
		<section className="border-stroke-soft-200 grid gap-3 rounded-xl border p-5">
			<h2 className="text-lg font-medium">Get the field guide newsletter</h2>
			<form
				className="flex flex-wrap gap-2"
				onSubmit={async (event) => {
					event.preventDefault();
					const response = await fetch(beaconPath('hubspot'), {
						cache: 'no-store',
						method: 'POST',
					}).catch(() => null);
					setStatus(
						response?.ok
							? 'Thanks, you are signed up (sent to HubSpot).'
							: 'Not sent: HubSpot is blocked until you allow it.'
					);
				}}
			>
				<input
					aria-label="Email"
					className="border-stroke-soft-200 bg-bg-white-0 h-10 min-w-0 flex-1 rounded-lg border px-3"
					defaultValue="sam@example.com"
					type="email"
				/>
				<button
					className="bg-primary text-primary-foreground h-10 rounded-lg px-4 font-medium"
					data-testid="site-subscribe"
					type="submit"
				>
					Subscribe
				</button>
			</form>
			{status ? (
				<p
					className="text-text-sub-600 text-sm"
					data-testid="site-subscribe-status"
				>
					{status}
				</p>
			) : null}
		</section>
	);
};

const SymptomChecker = () => {
	const [status, setStatus] = useState<string | null>(null);
	return (
		<section className="border-stroke-soft-200 grid gap-3 rounded-xl border p-5">
			<h2 className="text-lg font-medium">Check your symptoms</h2>
			<p className="text-text-sub-600 text-sm">
				A demo: pressing Check sends this fixed sample to a simulated health
				provider, if the symptom checker is allowed.
			</p>
			<form
				className="flex flex-wrap gap-2"
				onSubmit={async (event) => {
					event.preventDefault();
					const response = await fetch(beaconPath('symptom-checker'), {
						cache: 'no-store',
						method: 'POST',
					}).catch(() => null);
					setStatus(
						response?.ok
							? 'Allowed: the sample went to the simulated provider.'
							: 'Blocked: the symptom checker is not allowed yet, so nothing was sent.'
					);
				}}
			>
				<input
					aria-label="Sample symptoms"
					className="border-stroke-soft-200 bg-bg-weak-50 h-10 min-w-0 flex-1 rounded-lg border px-3"
					readOnly
					type="text"
					value="Sample: headache above 3,000 m"
				/>
				<button
					className="bg-primary text-primary-foreground h-10 rounded-lg px-4 font-medium"
					data-testid="site-symptoms"
					type="submit"
				>
					Check
				</button>
			</form>
			{status ? (
				<p
					className="text-text-sub-600 text-sm"
					data-testid="site-symptoms-status"
				>
					{status}
				</p>
			) : null}
		</section>
	);
};

const findActionButton = (action: 'accept' | 'reject' | 'customize') => {
	const stock = document.querySelector<HTMLElement>(
		`[data-action="${action}"]`
	);
	if (stock) {
		return stock;
	}
	const iabTestId = {
		accept: 'iab-consent-banner-accept-button',
		customize: 'iab-consent-banner-customize-button',
		reject: 'iab-consent-banner-reject-button',
	}[action];
	const iab = document.querySelector<HTMLElement>(
		`[data-testid="${iabTestId}"]`
	);
	if (iab) {
		return iab;
	}
	const label = {
		accept: /^accept all$/iu,
		customize: /^(?:customi[sz]e|preferences|manage options)$/iu,
		reject: /^reject all$/iu,
	}[action];
	return (
		[...document.querySelectorAll<HTMLElement>('button')].find((button) =>
			label.test(button.textContent?.trim() ?? '')
		) ?? null
	);
};

const findPrivacyLink = () =>
	document.querySelector<HTMLElement>('[data-testid="privacy-choices-link"]');

const delay = (ms: number): Promise<void> =>
	new Promise((resolve) => {
		window.setTimeout(resolve, ms);
	});

const waitForElement = (
	find: () => HTMLElement | null,
	timeout = 2500
): Promise<HTMLElement | null> => {
	const end = Date.now() + timeout;
	const poll = async (): Promise<HTMLElement | null> => {
		const found = find();
		if (found) {
			return found;
		}
		if (Date.now() >= end) {
			return null;
		}
		await delay(60);
		return poll();
	};
	return poll();
};

/**
 * Drives the banner into a requested state (choices open, accepted, rejected,
 * reopened) and listens for `sandbox:reopen` messages from the host shell.
 */
const FrameController = ({ state }: { state: PreviewState }) => {
	const surface = useSessionSurface();
	const driven = useRef(false);

	useEffect(() => {
		const onMessage = (event: MessageEvent<Partial<HostMessage>>) => {
			if (event.origin !== window.location.origin) {
				return;
			}
			if (event.data?.type === 'sandbox:reopen') {
				if (surface) {
					surface.openSettings();
				} else {
					findPrivacyLink()?.click();
				}
			}
		};
		window.addEventListener('message', onMessage);
		return () => window.removeEventListener('message', onMessage);
	}, [surface]);

	useEffect(() => {
		if (state === 'first' || driven.current) {
			return;
		}
		driven.current = true;
		let cancelled = false;
		const run = async () => {
			if (state === 'choices') {
				const customize = await waitForElement(
					() => findActionButton('customize'),
					1200
				);
				if (cancelled) {
					return;
				}
				if (customize) {
					customize.click();
				} else if (surface) {
					surface.openSettings();
				} else {
					findPrivacyLink()?.click();
				}
				return;
			}
			const action = state === 'rejected' ? 'reject' : 'accept';
			const button = await waitForElement(() => findActionButton(action), 1500);
			if (cancelled) {
				return;
			}
			button?.click();
			if (state === 'reopened') {
				await delay(250);
				if (cancelled) {
					return;
				}
				if (surface) {
					surface.openSettings();
				} else {
					(await waitForElement(findPrivacyLink, 1200))?.click();
				}
			}
		};
		void run();
		return () => {
			cancelled = true;
		};
	}, [state, surface]);

	return null;
};

const MaybeIAB = ({
	enabled,
	children,
}: {
	enabled: boolean;
	children: ReactNode;
}) =>
	enabled ? (
		<IABProvider
			cmpId={160}
			cmpVersion={1}
			gvl={SANDBOX_GVL}
		>
			{children}
		</IABProvider>
	) : (
		children
	);

const DemoPageContent = ({
	compact,
	focusGates,
	keys,
}: {
	compact: boolean;
	focusGates: boolean;
	keys: readonly string[];
}) => {
	if (focusGates) {
		return (
			<>
				<VideoGate />
				<MarketingPromoGate />
			</>
		);
	}
	const hasMarketing =
		keys.includes('google-ads') || keys.includes('meta-pixel');
	return (
		<>
			<header className="grid gap-3">
				<h1
					className={
						compact ? 'text-2xl font-semibold' : 'text-3xl font-semibold'
					}
				>
					Gear for every season
				</h1>
				<p className="text-text-sub-600 max-w-2xl text-base">
					Tents, packs and stoves tested on real trails. Browse the catalogue,
					read the field guides, or find a store near you.
				</p>
			</header>
			<section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
				{PRODUCTS.slice(0, compact ? 3 : 4).map((name) => (
					<article
						className="border-stroke-soft-200 grid gap-2 rounded-xl border p-3"
						key={name}
					>
						<div className="from-bg-weak-50 to-bg-soft-200 aspect-[4/3] rounded-lg bg-gradient-to-br" />
						<h3 className="font-medium">{name}</h3>
						<p className="text-text-sub-600 text-sm">
							Lightweight, weatherproof and built to last.
						</p>
					</article>
				))}
			</section>
			{!compact && keys.includes('youtube') ? <VideoGate /> : null}
			{!compact && hasMarketing ? <MarketingPromoGate /> : null}
			{!compact && keys.includes('hubspot') ? <Newsletter /> : null}
			{!compact && keys.includes('symptom-checker') ? <SymptomChecker /> : null}
		</>
	);
};

export const ShowcaseSite = ({ sandbox }: { sandbox: Sandbox }) => {
	useSandboxTick(sandbox);
	const { settings } = sandbox;
	const design = designById(settings.design);
	const ExtraUI = design.extraUI;
	const links = usePinnedLinksBottom();
	const components = useSdkComponents(
		settings.layout,
		links.bottom,
		design.components
	);
	const { keys, compact, iab, language } = settings;
	const rtl = isRtlLanguage(language);
	const focusGates =
		typeof window !== 'undefined' &&
		new URLSearchParams(window.location.search).get('focus') === 'gates';

	useEffect(() => {
		document.documentElement.classList.toggle(
			'dark',
			settings.scheme === 'dark'
		);
		document.documentElement.lang = language;
		document.documentElement.dir = rtl ? 'rtl' : 'ltr';
		const cls = design.rootClass;
		if (cls) {
			document.documentElement.classList.add(cls);
			return () => document.documentElement.classList.remove(cls);
		}
		return undefined;
	}, [settings.scheme, design.rootClass, language, rtl]);

	const useIabSurfaces = iab && design.id !== 'headless';

	return (
		<>
			{design.theme ? <ConsentTheme theme={design.theme} /> : null}
			<InthProvider
				options={{ components, theme: design.theme }}
				runtime={sandbox.runtime}
			>
				<ConsentSessionProvider session={sandbox.session}>
					<MaybeIAB enabled={iab}>
						<FrameController state={settings.previewState} />
						<div className="bg-bg-white-0 text-text-strong-950 min-h-dvh">
							<main
								className={`mx-auto grid max-w-5xl px-6 ${compact ? 'gap-6 pb-28' : 'gap-10 pb-40'}`}
								style={{
									paddingTop: links.height + (compact ? 24 : 40),
								}}
							>
								<nav className="border-stroke-soft-200 flex flex-wrap items-center gap-x-6 gap-y-2 border-b pb-4">
									<strong className="me-auto text-lg">Acme Outdoor</strong>
									<span>Tents</span>
									<span>Packs</span>
									<span>Stoves</span>
									<span>Field guides</span>
								</nav>
								<DemoPageContent
									compact={compact}
									focusGates={focusGates}
									keys={keys}
								/>
								<footer className="border-stroke-soft-200 text-text-sub-600 grid gap-4 border-t pt-4 text-sm">
									{compact ? null : (
										<section
											className="border-stroke-soft-200 bg-bg-weak-50 grid gap-1 rounded-lg border p-4 text-xs"
											data-testid="site-notice-at-collection"
											id="notice-at-collection"
										>
											<h2 className="text-text-strong-950 font-medium">
												Notice at Collection
											</h2>
											<p>
												Acme Outdoor collects device identifiers, browsing
												activity, and contact details for site measurement,
												advertising, and embedded media. You can opt out of sale
												or sharing at any time via Your Privacy Choices.
											</p>
										</section>
									)}
									<div className="flex flex-wrap items-center justify-between gap-3">
										<span>© Acme Outdoor</span>
										<PrivacyChoicesLink />
									</div>
								</footer>
							</main>
						</div>
						{ExtraUI ? <ExtraUI /> : null}
						{useIabSurfaces ? (
							<>
								<IABConsentBanner
									scrollLock={blocksPage(settings.layout)}
									trapFocus={blocksPage(settings.layout)}
								/>
								<IABConsentDialog />
							</>
						) : (
							<>
								<ConsentBanner
									{...design.bannerProps}
									blockUntilChoice={settings.layout.block || undefined}
								/>
								<OptOutConfirmation />
							</>
						)}
						{compact ? null : <ConsentBannerTrigger showWhen="after-consent" />}
					</MaybeIAB>
				</ConsentSessionProvider>
			</InthProvider>
		</>
	);
};
