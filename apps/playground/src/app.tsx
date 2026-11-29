import {
	ConsentBanner,
	ConsentBannerTrigger,
	ConsentTheme,
	InthProvider,
	OptOutConfirmation,
} from '@inth/react';
import { ConsentSessionProvider } from '@inth/react/headless';
import {
	IABConsentBanner,
	IABConsentDialog,
	IABProvider,
} from '@inth/react/iab';
import { useEffect } from 'react';
import type { ReactNode } from 'react';

import type { Sandbox } from './consent';
import { ScenarioTabs, SetupPanel } from './controls';
import { DebugPanel } from './debug-panel';
import { designById } from './designs/registry';
import { blocksPage } from './layout';
import { EffectsPanel, EnvelopePanel } from './live-panel';
import { isRtlLanguage } from './model/languages';
import { SANDBOX_GVL } from './model/mock-gvl';
import { OutcomePanel } from './outcome';
import { usePinnedLinksBottom, useSdkComponents } from './sdk-fit';
import { SitePreview } from './site-preview';
import { AlertBox, Panel } from './ui';
import { useSandboxTick } from './use-sandbox-tick';

const TryThis = ({ sandbox }: { sandbox: Sandbox }) => (
	<Panel title="Things to try">
		<ul className="text-text-sub-600 grid list-disc gap-1.5 ps-5 text-xs">
			{sandbox.settings.scenario.tryThis.map((tip) => (
				<li key={tip}>{tip}</li>
			))}
		</ul>
	</Panel>
);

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

export const App = ({ sandbox }: { sandbox: Sandbox }) => {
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

	useEffect(() => {
		document.documentElement.classList.toggle(
			'dark',
			settings.scheme === 'dark'
		);
		document.documentElement.lang = settings.language;
		document.documentElement.dir = isRtlLanguage(settings.language)
			? 'rtl'
			: 'ltr';
		const cls = design.rootClass;
		if (cls) {
			document.documentElement.classList.add(cls);
			return () => document.documentElement.classList.remove(cls);
		}
		return undefined;
	}, [settings.scheme, design.rootClass, settings.language]);

	return (
		<>
			{design.theme ? <ConsentTheme theme={design.theme} /> : null}
			<InthProvider
				options={{ components, theme: design.theme }}
				runtime={sandbox.runtime}
			>
				<ConsentSessionProvider session={sandbox.session}>
					<MaybeIAB enabled={settings.iab}>
						<div
							className="text-text-strong-950 mx-auto grid max-w-[1600px] grid-cols-[minmax(0,1fr)] gap-4 px-4 pb-48 text-sm"
							style={{ paddingTop: Math.max(links.height, 16) + 24 }}
						>
							<header className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3">
								<div className="flex flex-wrap items-center justify-between gap-2">
									<h1 className="text-lg font-semibold">
										Policy &amp; SDK Inspector
									</h1>
									{window.self === window.top ? (
										<a
											className="text-primary text-xs underline-offset-4 hover:underline"
											href="/"
										>
											← Back to SDK Playground
										</a>
									) : null}
								</div>
								<AlertBox
									testId="illustrative-warning"
									title="Illustrative only"
								>
									Every pack, catalogue fact and outcome here is a sandbox model
									built from the research folder. Counsel has not reviewed any
									of it, and none of it is legal advice.
								</AlertBox>
								<ScenarioTabs settings={settings} />
							</header>
							<main className="grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-4 min-[1100px]:grid-cols-[minmax(340px,2fr)_minmax(0,3fr)]">
								<div className="grid min-w-0 gap-4">
									<SetupPanel settings={settings} />
									<SitePreview sandbox={sandbox} />
									<EffectsPanel sandbox={sandbox} />
									<TryThis sandbox={sandbox} />
								</div>
								<div className="grid min-w-0 gap-4">
									<OutcomePanel
										session={sandbox.session}
										settings={settings}
									/>
									<EnvelopePanel sandbox={sandbox} />
									<DebugPanel sandbox={sandbox} />
								</div>
							</main>
						</div>
						{ExtraUI ? <ExtraUI /> : null}
						{settings.iab ? (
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
						<ConsentBannerTrigger />
					</MaybeIAB>
				</ConsentSessionProvider>
			</InthProvider>
		</>
	);
};
