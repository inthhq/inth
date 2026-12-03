/**
 * Mount a prerendered `.astro` fragment on the policies session.
 */

import type { InthClientOptionsExtension } from '@inth/astro';
import {
	boot,
	getConsentClient,
	registerDialogAdapter,
	registerDialogSurface,
	registerIAB,
	registerTransport,
} from '@inth/astro/client';
import { createLazyIABFactory } from '@inth/sdk/runtime';
import type { RuntimeContract } from '@inth/sdk/runtime';
import { mountRuntimeIAB } from '@inth/sdk/runtime/on-demand';
import { policyPacks } from '@inth/sdk/session';
import { createSessionTestingTransport } from '@inth/sdk/testing';
import { waitFor } from 'storybook/test';
import prerendered from 'virtual:inth-astro-prerendered';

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
import { requireStoryVariant } from './story-variants';
import type { AstroStoryVariant, AstroUIAdapter } from './story-variants';

const DIALOG_HOST_ID = 'inth-dialog-host';

const sessionFactory = createStorybookSessionFactory({
	createSessionTestingTransport,
	policyPacks,
});

const registered = new Set<string>();
let activeContract: RuntimeContract = sessionFactory.createContract({
	place: 'DE',
});

registerTransport(() => activeContract);

const mapOptOutState = (
	state: AstroStoryVariant['optOutState']
): StorybookOptOutSeedKind | undefined => {
	if (state === 'request-confirmed') {
		return 'confirmed';
	}
	return state;
};

const promptPresentationOf = (
	variant: AstroStoryVariant
): StorybookSessionOptions['presentation'] => {
	const promptPres = variant.options?.presentation?.prompt as
		| {
				blockUntilChoice?: boolean;
				container?: NonNullable<
					StorybookSessionOptions['presentation']
				>['container'];
				edgeStyle?: 'inset' | 'flush';
		  }
		| undefined;
	const block =
		variant.policyBlock === true || promptPres?.blockUntilChoice === true;
	if (!block && !promptPres?.container) {
		return undefined;
	}
	return {
		block,
		close: false,
		container: promptPres?.container ?? {
			position: 'start',
			type: 'card',
		},
		edgeStyle: promptPres?.edgeStyle ?? 'inset',
	};
};

const sessionOptionsForVariant = (
	variant: AstroStoryVariant
): StorybookSessionOptions => {
	if (variant.options?.iab) {
		return { iab: true, territory: 'DE' };
	}
	if (variant.prompt) {
		return {
			gpc: variant.prompt.gpc,
			place: variant.prompt.region === 'eu' ? 'DE' : 'US-CA',
			presentation: {
				block: variant.prompt.blockUntilChoice ?? false,
				close: false,
				container: variant.prompt.container,
				edgeStyle: variant.prompt.edgeStyle ?? 'inset',
			},
		};
	}
	if (
		variant.options?.policy === 'opt-out' ||
		variant.openOptOutConfirmation ||
		variant.optOutState
	) {
		const optOut =
			mapOptOutState(variant.optOutState) ??
			(variant.openOptOutConfirmation === 'signal' ? 'signal' : undefined);
		const isGpc =
			optOut === 'gpc' ||
			optOut === 'signal' ||
			variant.openOptOutConfirmation === 'signal';
		return {
			gpc: isGpc,
			optOut,
			place: 'US-CA',
		};
	}
	return {
		place: 'DE',
		presentation: promptPresentationOf(variant),
	};
};

const registerAdapters = function registerAdapters(ui: AstroUIAdapter): void {
	if (registered.has(ui)) {
		return;
	}
	registered.add(ui);

	if (ui === 'react') {
		registerDialogAdapter(
			'react',
			async () => (await import('@inth/astro/ui/react')).reactDialogAdapter
		);
		registerDialogSurface(
			'react',
			() => import('@inth/astro/islands/iab-dialog-surface.tsx')
		);
		return;
	}

	if (ui === 'vue') {
		registerDialogAdapter(
			'vue',
			async () => (await import('@inth/astro/ui/vue')).vueDialogAdapter
		);
		registerDialogSurface(
			'vue',
			() => import('@inth/astro/islands/iab-dialog-surface.vue')
		);
		return;
	}

	registerDialogAdapter(
		'svelte',
		async () => (await import('@inth/astro/ui/svelte')).svelteDialogAdapter
	);
	registerDialogSurface(
		'svelte',
		() => import('@inth/astro/islands/iab-dialog-surface.svelte')
	);
};

const clearCookies = function clearCookies(): void {
	for (const cookie of document.cookie.split(';')) {
		const name = cookie.split('=')[0]?.trim();
		if (name) {
			document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/`;
		}
	}
};

const resetPage = function resetPage(): void {
	getConsentClient()?.dispose();
	document.getElementById(DIALOG_HOST_ID)?.remove();
	for (const host of document.querySelectorAll('[data-inth-story-host]')) {
		host.remove();
	}
	document.documentElement.classList.remove('inth-dark');
	window.localStorage.clear();
	clearCookies();
};

export const renderAstroStory = function renderAstroStory(
	variantId: string,
	extension?: InthClientOptionsExtension
): HTMLElement {
	const variant = requireStoryVariant(variantId);
	const entry = prerendered[variantId];
	if (!entry) {
		throw new Error(`Astro variant "${variantId}" was not prerendered.`);
	}

	resetPage();
	const sessionOpts = sessionOptionsForVariant(variant);
	activeContract = sessionFactory.createContract(sessionOpts);
	registerAdapters(variant.ui ?? 'react');
	if (variant.options?.iab) {
		registerIAB({
			...createLazyIABFactory(
				() => import('../../../packages/sdk/iab/src/index')
			),
			mount: mountRuntimeIAB,
		});
	}

	const host = document.createElement('div');
	host.setAttribute('data-inth-story-host', variantId);
	host.innerHTML = entry.html;

	const baseConfig =
		entry.config && typeof entry.config === 'object'
			? (entry.config as Record<string, unknown>)
			: {};
	(window as unknown as Record<string, unknown>).__inthAstroConfig = {
		...baseConfig,
	};

	if (variant.dark) {
		document.documentElement.classList.add('inth-dark');
	}

	const isAccount = isAccountOptOutSeed(sessionOpts.optOut);
	const gpc = Boolean(sessionOpts.gpc);
	const bootOptions: Record<string, unknown> = {
		...(entry.options as Record<string, unknown>),
		reloadOnConsentRevoked: false,
	};
	if (gpc) {
		bootOptions.overrides = { gpc: true };
	}
	const bootExtension: InthClientOptionsExtension | undefined = isAccount
		? { ...extension, user: STORYBOOK_ACCOUNT_USER }
		: extension;

	setTimeout(() => {
		if (!host.isConnected) {
			return;
		}
		const client = boot(
			bootOptions as Parameters<typeof boot>[0],
			bootExtension
		);
		const { kernel } = client.runtime;
		const afterInit = async () => {
			if (kernel.getSnapshot().policyPending) {
				await new Promise<void>((resolve) => {
					const unsub = kernel.subscribe((snap) => {
						if (!snap.policyPending) {
							unsub();
							resolve();
						}
					});
					if (!kernel.getSnapshot().policyPending) {
						unsub();
						resolve();
					}
				});
			}
			if (
				!variant.openOptOutConfirmation &&
				(sessionOpts.optOut === 'request' || sessionOpts.optOut === 'confirmed')
			) {
				await seedStorybookSessionKernel(kernel, {
					optOut: sessionOpts.optOut,
				});
			}
			if (variant.openDialog) {
				await client.openDialog(variant.openDialog);
			}
			if (variant.openOptOutConfirmation) {
				await client.optOut();
			}
		};
		if (
			sessionOpts.optOut === 'request' ||
			sessionOpts.optOut === 'confirmed' ||
			variant.openDialog ||
			variant.openOptOutConfirmation
		) {
			void afterInit();
		}
		if (variant.prompt) {
			host
				.querySelector('[data-testid="consent-dialog-trigger"]')
				?.addEventListener('click', () => {
					void client.openDialog('preferences');
				});
		}
	}, 0);

	return host;
};

export const whenPromptReady = async function whenPromptReady(): Promise<void> {
	await waitFor(
		() => {
			if (
				!document.querySelector(
					'[data-testid="consent-banner-announcement"][role="status"]'
				)
			) {
				throw new Error('The consent prompt has not mounted yet.');
			}
		},
		{ timeout: 5000 }
	);
};
