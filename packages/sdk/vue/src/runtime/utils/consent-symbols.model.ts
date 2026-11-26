import type { ConsentKernel, ConsentSnapshot } from '@inth/sdk/engine';
import type { ConsentActiveUI } from '@inth/sdk/schema/config';
import type { InjectionKey, MaybeRefOrGetter, Ref } from 'vue';

import type { ConsentConfig } from '../config';
import type { VueConsentDisplayData } from '../display-data.model';
import type { SessionSurface } from '../session-surface';
import type { VueConsentKernelContext } from '../vue-consent-kernel-context.model';

export const symbolInit = Symbol('inth:init') as InjectionKey<
	Ref<VueConsentDisplayData | undefined>
>;
export const symbolConsent = Symbol('inth:consent') as InjectionKey<
	Readonly<Ref<ConsentSnapshot['explicitChoice']>>
>;
export const symbolActiveUI = Symbol('inth:activeUI') as InjectionKey<
	Ref<ConsentActiveUI>
>;
export const symbolKernel = Symbol(
	'inth:kernel'
) as InjectionKey<ConsentKernel>;
export const symbolSnapshot = Symbol('inth:snapshot') as InjectionKey<
	Ref<ConsentSnapshot>
>;
export const symbolKernelContext = Symbol(
	'inth:kernel-context'
) as InjectionKey<VueConsentKernelContext>;
export const symbolSessionSurface = Symbol(
	'inth:session-surface'
) as InjectionKey<Readonly<Ref<SessionSurface | null>>>;
/**
 * Contract 2: whether the stock banner owes a prompt whose container has
 * not reached the page yet. The floating trigger and the required links
 * wait for it, so the page reads in React's order (prompt, links,
 * trigger) however late the container's chunk arrives.
 */
export const symbolSessionPromptPending = Symbol(
	'inth:session-prompt-pending'
) as InjectionKey<Ref<boolean>>;

/**
 * The app's Inth config, as the plugin provides it. Here rather than next
 * to `useConsentConfig`, so code that only provides or reads the raw config
 * does not bring the theme and experiment merge into its chunk.
 */
export const consentConfigKey: InjectionKey<
	MaybeRefOrGetter<Partial<ConsentConfig> | undefined>
> = Symbol('inth:config');

/** Provided by `InthProvider` so `ConsentDialog` does not mount a second embedded confirmation host. */
export const symbolConfirmationHosted: InjectionKey<boolean> = Symbol(
	'inth:confirmation-hosted'
);
