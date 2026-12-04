import { policyPacks } from '@inth/sdk/session';
import { createSessionTestingTransport } from '@inth/sdk/testing';
import type { App } from 'vue';
import {
	getCurrentInstance,
	h,
	onUnmounted,
	provide,
	render,
	watch,
} from 'vue';

import { mockGVL } from '../../../packages/sdk/react/src/components/iab/__tests__/fixtures/mock-consent-state';
import { consentConfigKey } from '../../../packages/sdk/vue/src/runtime/composables/config';
import type { ConsentConfig } from '../../../packages/sdk/vue/src/runtime/config';
import { createVueConsentKernelContext } from '../../../packages/sdk/vue/src/runtime/create-vue-consent-kernel-context';
import { SessionRequiredLinks } from '../../../packages/sdk/vue/src/runtime/session-parts';
import {
	symbolActiveUI,
	symbolConsent,
	symbolInit,
	symbolKernel,
	symbolKernelContext,
	symbolSessionPromptPending,
	symbolSessionSurface,
	symbolSnapshot,
} from '../../../packages/sdk/vue/src/runtime/utils/consent-symbols.model';
import type { VueConsentKernelContext } from '../../../packages/sdk/vue/src/runtime/vue-consent-kernel-context.model';
import {
	storybookIABPresentation,
	storybookPresentation,
} from '../../storybook-consent-policy';
import {
	createStorybookSessionFactory,
	isAccountOptOutSeed,
	seedStorybookSessionKernel,
	STORYBOOK_ACCOUNT_USER,
} from '../../storybook-session-policy';
import type {
	StorybookOptOutSeedKind,
	StorybookSessionOptions,
} from '../../storybook-session-policy';

const sessionFactory = createStorybookSessionFactory({
	createSessionTestingTransport,
	policyPacks,
});

export const createStorybookSessionContract = sessionFactory.createContract;

type StoryActiveUI = 'banner' | 'dialog' | null;

export const storybookConsentConfig: ConsentConfig = {
	consentCategories: [
		'necessary',
		'functionality',
		'measurement',
		'experience',
		'marketing',
	],
	iframeBlocker: false,
	persistence: false,
	presentation: storybookPresentation,
	reloadOnConsentRevoked: false,
} as ConsentConfig;

export const provideStorybookConsentContext =
	function provideStorybookConsentContext(
		app: App | null,
		context: VueConsentKernelContext,
		config: ConsentConfig
	) {
		if (app) {
			app.provide(consentConfigKey, config);
			app.provide(symbolKernelContext, context);
			app.provide(symbolKernel, context.kernel);
			app.provide(symbolSnapshot, context.snapshot);
			app.provide(symbolInit, context.init);
			app.provide(symbolActiveUI, context.activeUI);
			app.provide(symbolConsent, context.storedConsent);
			app.provide(symbolSessionSurface, context.sessionSurface);
			app.provide(symbolSessionPromptPending, context.promptPending);
			return;
		}

		provide(consentConfigKey, config);
		provide(symbolKernelContext, context);
		provide(symbolKernel, context.kernel);
		provide(symbolSnapshot, context.snapshot);
		provide(symbolInit, context.init);
		provide(symbolActiveUI, context.activeUI);
		provide(symbolConsent, context.storedConsent);
		provide(symbolSessionSurface, context.sessionSurface);
		provide(symbolSessionPromptPending, context.promptPending);
	};

const syncInitialState = function syncInitialState(
	context: VueConsentKernelContext,
	activeUI: StoryActiveUI,
	seedOptions?: Pick<
		StorybookSessionOptions,
		'consents' | 'optOut' | 'withServices'
	>
): () => void {
	let applied = false;
	const stop = watch(
		() => context.snapshot.value.policyPending,
		(pending) => {
			if (pending || applied) {
				return;
			}
			applied = true;
			stop();
			void (async () => {
				if (seedOptions) {
					await seedStorybookSessionKernel(context.kernel, seedOptions);
				}
				if (activeUI === 'dialog') {
					context.kernel.set.activeUI('dialog');
				} else if (activeUI === null) {
					context.sessionSurface.value?.controller.hideBanner();
					context.kernel.set.activeUI('none');
				}
			})();
		},
		{ immediate: true }
	);
	return stop;
};

const placeLinksInOrder = function placeLinksInOrder(host: HTMLElement): void {
	if (!host.firstElementChild || host.contains(document.activeElement)) {
		return;
	}
	const trigger =
		[...document.body.children].find(
			(child) =>
				child !== host &&
				(child.matches('[data-inth-trigger]') ||
					child.querySelector('[data-inth-trigger]') !== null)
		) ?? null;
	if (!host.isConnected || host.nextElementSibling !== trigger) {
		document.body.insertBefore(host, trigger);
	}
};

const mountStorybookRequiredLinks = function mountStorybookRequiredLinks(
	context: VueConsentKernelContext,
	config: ConsentConfig
): () => void {
	if (typeof document === 'undefined') {
		return () => undefined;
	}
	const appContext = getCurrentInstance()?.appContext ?? null;
	const host = document.createElement('div');
	const vnode = h(SessionRequiredLinks, {
		nonce: config.nonce,
		surface: context.sessionSurface,
	});
	vnode.appContext = appContext;
	render(vnode, host);
	let mounted = false;
	const observer = new MutationObserver(() => {
		if (mounted) {
			placeLinksInOrder(host);
		}
	});
	const stop = watch(
		context.promptPending,
		(pending) => {
			if (!pending && !mounted) {
				mounted = true;
				placeLinksInOrder(host);
				observer.observe(document.body, { childList: true });
			}
		},
		{ flush: 'post', immediate: true }
	);
	return () => {
		stop();
		observer.disconnect();
		render(null, host);
		host.remove();
	};
};

export const useStorybookOptOutConsent = function useStorybookOptOutConsent(
	kind: StorybookOptOutSeedKind,
	options: {
		activeUI?: StoryActiveUI;
		configOverrides?: Partial<ConsentConfig>;
		sessionOptions?: StorybookSessionOptions;
	} = {}
) {
	const gpc = kind === 'gpc' || kind === 'signal';
	const isAccount = isAccountOptOutSeed(kind);
	const sessionOpts: StorybookSessionOptions = {
		gpc,
		optOut: kind,
		place: 'US-CA',
		...options.sessionOptions,
	};
	const baseConfig: Record<string, unknown> = {
		...storybookConsentConfig,
		contract: createStorybookSessionContract(sessionOpts),
	};
	if (gpc) {
		baseConfig.overrides = { gpc: true };
	}
	if (isAccount) {
		baseConfig.user = STORYBOOK_ACCOUNT_USER;
	}
	const config: ConsentConfig = {
		...baseConfig,
		...options.configOverrides,
	} as ConsentConfig;
	const context = createVueConsentKernelContext({ config });
	provideStorybookConsentContext(null, context, config);
	const unmountLinks = mountStorybookRequiredLinks(context, config);
	// A first layer the session still owes stays up, as React's provider
	// leaves it: `null` would put it away before the story starts.
	const stopWatch = syncInitialState(context, options.activeUI ?? 'banner', {
		optOut: kind,
	});
	context.start();
	onUnmounted(() => {
		stopWatch();
		unmountLinks();
		context.dispose();
	});
	return context;
};

export const useStorybookConsent = function useStorybookConsent(
	activeUI: StoryActiveUI,
	configOverrides?: Partial<ConsentConfig>,
	sessionOptions?: StorybookSessionOptions,
	storedConsent?: Record<string, boolean>
) {
	const consents = storedConsent ?? sessionOptions?.consents;
	const sessionOpts: StorybookSessionOptions = {
		consents,
		place: 'DE',
		...sessionOptions,
	};
	const config: ConsentConfig = {
		...storybookConsentConfig,
		contract: createStorybookSessionContract(sessionOpts),
		...configOverrides,
	} as ConsentConfig;
	const context = createVueConsentKernelContext({ config });
	provideStorybookConsentContext(null, context, config);
	const unmountLinks = mountStorybookRequiredLinks(context, config);
	const stopWatch = syncInitialState(context, activeUI, {
		consents,
		withServices: sessionOptions?.withServices,
	});
	context.start();
	onUnmounted(() => {
		stopWatch();
		unmountLinks();
		context.dispose();
	});
	return context;
};

/**
 * Provide an IAB policies-session kernel context to a story.
 */
export const useStorybookIABConsent = function useStorybookIABConsent(
	activeUI: StoryActiveUI,
	configOverrides?: Partial<ConsentConfig>
) {
	const config: ConsentConfig = {
		...storybookConsentConfig,
		contract: createStorybookSessionContract({ iab: true, territory: 'DE' }),
		iab: { cmpId: 160, gvl: mockGVL },
		presentation: storybookIABPresentation,
		...configOverrides,
	} as ConsentConfig;
	const context = createVueConsentKernelContext({ config });
	provideStorybookConsentContext(null, context, config);
	const stopWatch = syncInitialState(context, activeUI);
	context.start();
	onUnmounted(() => {
		stopWatch();
		context.dispose();
	});
	return context;
};
