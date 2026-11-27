import type {
	PreferencesPresentation,
	PresentationAction,
	PromptPresentation,
} from '@inth/sdk/engine';
import { computed, toValue } from 'vue';
import type { ComputedRef, MaybeRefOrGetter } from 'vue';

import { useSessionSurface } from '../session-surface';
import { useConsentConfig } from './config';
import { useResolvedPresentation } from './use-experiment';

const DEFAULT_PROMPT_GROUPS: PresentationAction[][] = [
	['reject', 'accept'],
	['customize'],
];
const DEFAULT_PREFERENCES_GROUPS: PresentationAction[][] = [
	['reject', 'accept'],
	['save'],
];

const normalizeActionGroups = function normalizeActionGroups(
	layout: (PresentationAction | PresentationAction[])[]
): PresentationAction[][] {
	return layout.map((item) => (Array.isArray(item) ? item : [item]));
};

const resolveActionGroups = (
	surface: 'prompt' | 'preferences',
	local: PromptPresentation | PreferencesPresentation | undefined,
	sessionGroups: readonly (readonly PresentationAction[])[] | undefined
): PresentationAction[][] => {
	const localLayout = (
		local as
			| { layout?: (PresentationAction | PresentationAction[])[] }
			| undefined
	)?.layout;
	if (localLayout) {
		return normalizeActionGroups(localLayout);
	}
	if (sessionGroups) {
		return sessionGroups as PresentationAction[][];
	}
	return surface === 'prompt'
		? DEFAULT_PROMPT_GROUPS
		: DEFAULT_PREFERENCES_GROUPS;
};

const resolveBlocking = (
	surface: 'prompt' | 'preferences',
	local: PromptPresentation | PreferencesPresentation | undefined,
	hostPresentation:
		| {
				prompt?: { blockUntilChoice?: boolean };
				preferences?: { blocking?: boolean };
		  }
		| undefined,
	sessionBlocking: boolean | undefined
): boolean => {
	if (surface === 'prompt') {
		return Boolean(
			(local as PromptPresentation | undefined)?.blockUntilChoice ??
			hostPresentation?.prompt?.blockUntilChoice ??
			sessionBlocking
		);
	}
	return Boolean(
		(local as PreferencesPresentation | undefined)?.blocking ??
		hostPresentation?.preferences?.blocking ??
		true
	);
};

const resolvePrimaryActions = (
	surface: 'prompt' | 'preferences',
	local: PromptPresentation | PreferencesPresentation | undefined,
	sessionPrimary: readonly PresentationAction[] | undefined
): PresentationAction[] => {
	const localPrimary = (
		local as { primaryActions?: PresentationAction[] } | undefined
	)?.primaryActions;
	if (localPrimary) {
		return localPrimary;
	}
	if (sessionPrimary) {
		return sessionPrimary as PresentationAction[];
	}
	return surface === 'prompt' ? ['customize'] : ['save'];
};

const resolveDirection = (
	local: PromptPresentation | PreferencesPresentation | undefined,
	configured: PromptPresentation | PreferencesPresentation | undefined
): 'row' | 'column' =>
	(local as { direction?: 'row' | 'column' } | undefined)?.direction ??
	(configured as { direction?: 'row' | 'column' } | undefined)?.direction ??
	'row';

/**
 * Resolve surface action layout and blocking for Vue components from the
 * policies session envelope and host presentation options.
 */
export const useConsentPolicyActions = function useConsentPolicyActions(
	surface: 'prompt' | 'preferences',
	override?: MaybeRefOrGetter<
		PromptPresentation | PreferencesPresentation | undefined
	>
) {
	const session = useSessionSurface();
	const hostPresentation = useResolvedPresentation();
	const presentation = computed(() => {
		const local = toValue(override);
		const configured =
			surface === 'prompt'
				? hostPresentation.value?.prompt
				: hostPresentation.value?.preferences;
		const actions =
			surface === 'prompt'
				? (session.value?.banner?.footer ?? session.value?.first)
				: session.value?.settings;
		const actionGroups = resolveActionGroups(
			surface,
			local,
			actions?.actionGroups as
				| readonly (readonly PresentationAction[])[]
				| undefined
		);
		const primaryActions = resolvePrimaryActions(
			surface,
			local,
			actions?.primaryActions as readonly PresentationAction[] | undefined
		);
		const direction = resolveDirection(local, configured);
		const blocking = resolveBlocking(
			surface,
			local,
			hostPresentation.value,
			session.value?.blocking
		);
		return {
			actionGroups,
			blocking,
			container: session.value?.layout ?? undefined,
			direction,
			primaryActions,
			shouldFillActions: direction === 'column',
		};
	});

	return {
		actionGroups: computed(() => presentation.value.actionGroups),
		blocking: computed(() => presentation.value.blocking),
		direction: computed(() => presentation.value.direction),
		presentation,
		primaryActions: computed(() => presentation.value.primaryActions),
		shouldFillActions: computed(() => presentation.value.shouldFillActions),
	};
};

/** The scroll and focus options a surface or the config can set. */
export interface FocusOptions {
	readonly scrollLock?: boolean;
	readonly trapFocus?: boolean;
}

/** One blocking mode from the scroll and focus options, as one value. */
const fromFocusOptions = (options: FocusOptions): boolean | undefined =>
	options.scrollLock === false || options.trapFocus === false
		? false
		: (options.scrollLock ?? options.trapFocus);

/**
 * The blocking the IAB banner and dialog ask for through their
 * `scrollLock` and `trapFocus` props, or the config's.
 *
 * @internal
 */
export const useFocusBlocking = function useFocusBlocking(
	surface: 'prompt' | 'preferences',
	local: MaybeRefOrGetter<FocusOptions> = {}
): ComputedRef<boolean | undefined> {
	const config = useConsentConfig();
	const hostPresentation = useResolvedPresentation();
	return computed(() => {
		const explicit =
			surface === 'prompt'
				? hostPresentation.value?.prompt?.blockUntilChoice
				: hostPresentation.value?.preferences?.blocking;
		if (explicit !== undefined) {
			return undefined;
		}
		return (
			fromFocusOptions(toValue(local)) ??
			fromFocusOptions({
				scrollLock: config.value.scrollLock,
				trapFocus: config.value.trapFocus,
			})
		);
	});
};
