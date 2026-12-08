'use client';

import type { AllConsentNames, Translations } from '@inth/sdk/engine';
import { grantConsentGateCategory } from '@inth/sdk/surface-actions';
import { resolveSurfaceTranslations } from '@inth/sdk/surface-state';
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';
import { useCallback, useEffect, useMemo } from 'react';

import { useSessionSurface } from '../context/session-surface-context';
import {
	useTranslations as useKernelTranslations,
	useRegisterConsentCategories,
	useSetActiveUI,
} from '../hooks';
import { useCategoryAllowed } from '../hooks/use-category-allowed';
import { useIsHydrated } from '../hooks/use-is-hydrated';
import { useKernel } from '../use-kernel';
import { useTranslations } from './use-translations';

const EN_FALLBACK_TRANSLATIONS = resolveSurfaceTranslations({}) as Translations;

/**
 * What a consent gate should render for its category.
 *
 * - `'granted'`: consent is given and the page has hydrated. Render the
 *   children.
 * - `'pending'`: consent is given but the page hasn't hydrated yet. Render
 *   nothing.
 * - `'denied'`: consent isn't given. Render a placeholder with a grant
 *   action.
 * - `'policy-blocked'`: strict policy scope excludes this category. Render
 *   the policy message and no grant action.
 */
export type ConsentGateState =
	| 'granted'
	| 'pending'
	| 'denied'
	| 'policy-blocked';

/**
 * The state, copy and grant action for one consent-gated category.
 */
export interface UseConsentGateResult {
	/** What to render. See {@link ConsentGateState}. */
	state: ConsentGateState;
	/** Translated category title, falling back to the category name. */
	categoryTitle: string;
	/** Translated placeholder title with `{category}` filled in. */
	title: string | undefined;
	/** Translated grant-button label with `{category}` filled in. */
	actionLabel: string | undefined;
	/** Translated policy-blocked message, with the English fallback. */
	policyBlockedMessage: string;
	/**
	 * Records an explicit grant of this category alone, as the stock gate
	 * button does. Every other category keeps its current value. When the
	 * policy can't take a grant of this category on its own (an IAB TCF
	 * policy, or a category it doesn't offer or has locked), it opens the
	 * consent dialog instead.
	 */
	requestConsent: () => void;
}

/**
 * Shown when the translations have no `consentGate.policyBlocked` message.
 *
 * @internal
 */
export const DEFAULT_POLICY_BLOCKED_MESSAGE =
	"This content is unavailable under your region's consent policy.";

/**
 * The translated copy for a gate on one category. The stock `ConsentGate`
 * parts read their default text from here, so the hook and the parts
 * always agree.
 *
 * @returns The category title, placeholder title, button label and
 * policy-blocked message.
 * @internal
 */
export const resolveConsentGateCopy = function resolveConsentGateCopy(
	translations: Translations,
	category: AllConsentNames
): Omit<UseConsentGateResult, 'state' | 'requestConsent'> {
	const { consentGate, consentTypes } = translations;
	const categoryTitle =
		consentTypes?.[category as keyof typeof consentTypes]?.title ?? category;
	return {
		actionLabel: consentGate?.actionButton?.replace(
			'{category}',
			categoryTitle
		),
		categoryTitle,
		policyBlockedMessage:
			consentGate?.policyBlocked ?? DEFAULT_POLICY_BLOCKED_MESSAGE,
		title: consentGate?.title
			? consentGate.title.replace('{category}', categoryTitle)
			: undefined,
	};
};

/**
 * The gate button's action: grant `category` alone through the policies
 * session, or open the consent dialog when the policy can't take that
 * grant on its own. See `UseConsentGateResult.requestConsent`.
 *
 * @internal
 */
export const useGrantConsentGateCategory = function useGrantConsentGateCategory(
	category: AllConsentNames
): () => void {
	const kernel = useKernel();
	const setActiveUI = useSetActiveUI();
	return useCallback(() => {
		const grant = async () => {
			if (!(await grantConsentGateCategory(kernel, category))) {
				setActiveUI('dialog');
			}
		};
		void grant();
	}, [category, kernel, setActiveUI]);
};

/**
 * Reads what a consent gate on one category should render, with its
 * translated copy and an action that grants the category.
 *
 * Use it to build a custom gate around an iframe or widget. The stock
 * `ConsentGate` uses the same hook, so a custom gate follows the same
 * rules:
 *
 * - The state follows the category's effective permission, the value
 *   `useConsent(category)` returns.
 * - Granted content waits for hydration. The server HTML never contains
 *   it, so an iframe inside a streamed `Suspense` boundary loads once.
 * - Under a policy with `scopeMode: 'strict'`, a category outside the
 *   policy scope is `'policy-blocked'`. `necessary` is always in scope.
 * - Server rendering and hydration evaluate the snapshot at its own
 *   evaluation time and never read the clock, so the gate can sit in a
 *   statically prerendered page.
 *
 * On mount the hook registers the category with the provider, so the
 * consent dialog lists it.
 *
 * @param category - The consent category the content needs, such as
 * `'marketing'`.
 * @throws {Error} When called outside an `InthProvider`.
 *
 * @example
 * ```tsx
 * import { useConsentGate } from '@inth/react/headless';
 * import type { ReactNode } from 'react';
 *
 * function VideoGate({ children }: { children: ReactNode }) {
 * 	const { state, title, actionLabel, policyBlockedMessage, requestConsent } =
 * 		useConsentGate('marketing');
 * 	if (state === 'granted') return children;
 * 	if (state === 'pending') return null;
 * 	if (state === 'policy-blocked') return <p>{policyBlockedMessage}</p>;
 * 	return (
 * 		<div>
 * 			<p>{title}</p>
 * 			<button type="button" onClick={requestConsent}>
 * 				{actionLabel}
 * 			</button>
 * 		</div>
 * 	);
 * }
 * ```
 */
/**
 * Resolves the gate's copy and text direction for the active locale. When a
 * non-English locale has no `consentGate` bundle registered and falls back to
 * English templates, pairs those templates with English category titles and
 * `dir="ltr"` instead of mixing English prose with a non-English/RTL category.
 *
 * @internal
 */
export const useConsentGateCopy = function useConsentGateCopy(
	category: AllConsentNames
): Omit<UseConsentGateResult, 'state' | 'requestConsent'> & {
	dir: 'ltr' | 'rtl';
} {
	const kernelTranslations = useKernelTranslations();
	const translations = useTranslations();

	return useMemo(() => {
		const language = kernelTranslations?.language;
		const isEnglish = !language || language.toLowerCase().startsWith('en');
		const rawGate = (
			kernelTranslations?.translations as
				| { consentGate?: { title?: string; actionButton?: string } }
				| undefined
		)?.consentGate;
		const hasLocalizedGate = Boolean(rawGate?.title || rawGate?.actionButton);

		if (!isEnglish && !hasLocalizedGate) {
			return {
				...resolveConsentGateCopy(EN_FALLBACK_TRANSLATIONS, category),
				dir: 'ltr' as const,
			};
		}
		return {
			...resolveConsentGateCopy(translations, category),
			dir: getTextDirection(language),
		};
	}, [category, kernelTranslations, translations]);
};

const operationHasTarget = (
	operation: string
): { service: string; operation?: string } => {
	const slash = operation.indexOf('/');
	return slash === -1
		? { service: operation }
		: {
				operation: operation.slice(slash + 1),
				service: operation.slice(0, slash),
			};
};

export const useConsentGate = function useConsentGate(
	category: AllConsentNames
): UseConsentGateResult {
	const kernelAllowed = useCategoryAllowed(category);
	const surface = useSessionSurface();
	const session = surface?.session;
	let isAllowed: boolean;
	// The kernel's grant stands while the session catches up: a banner tap
	// the page applied before the engine is in the kernel's snapshot before
	// the session records it. Reading only the session then would close the
	// gate for a moment and load its content again.
	if (kernelAllowed) {
		isAllowed = true;
	} else if (session) {
		if (session.has(category)) {
			isAllowed = true;
		} else {
			// Under per-operation granularity (e.g. `vendors: 'choice'`),
			// `accept-all` and individual operation toggles open the operation
			// gates under `purpose:${category}` rather than the synthetic
			// `purpose:${category}` gate. Allow the category gate when every
			// operation switch under that purpose is open.
			const purposeOps =
				surface.envelope?.controls.filter(
					(c) =>
						c.kind === 'operation-switch' &&
						c.parent === `purpose:${category}` &&
						c.operation !== undefined
				) ?? [];
			isAllowed =
				purposeOps.length > 0 &&
				purposeOps.every((c) =>
					session.has(operationHasTarget(c.operation as string))
				);
		}
	} else {
		isAllowed = false;
	}
	const isHydrated = useIsHydrated();
	const registerConsentCategories = useRegisterConsentCategories();
	const requestConsent = useGrantConsentGateCategory(category);

	useEffect(() => {
		registerConsentCategories([category]);
	}, [category, registerConsentCategories]);

	const copy = useConsentGateCopy(category);

	let state: ConsentGateState;
	if (isAllowed) {
		state = isHydrated ? 'granted' : 'pending';
	} else {
		state = 'denied';
	}

	return useMemo(
		() => ({ ...copy, requestConsent, state }),
		[copy, requestConsent, state]
	);
};
