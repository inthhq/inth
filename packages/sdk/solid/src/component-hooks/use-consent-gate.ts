import type { AllConsentNames, Translations } from '@inth/sdk/engine';
import { grantConsentGateCategory } from '@inth/sdk/surface-actions';
import { resolveSurfaceTranslations } from '@inth/sdk/surface-state';
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';
import { createEffect, createMemo, createSignal, onSettled } from 'solid-js';
import type { Accessor } from 'solid-js';

import { useConsentContext, useKernel } from '../context';
import {
	useHas,
	useRegisterConsentCategories,
	useSessionSurface,
	useSetActiveUI,
} from '../hooks';
import { read } from '../utils/accessors';
import type { MaybeAccessor } from '../utils/accessors';
import { useTranslations } from './use-translations';

const EN_FALLBACK_TRANSLATIONS = resolveSurfaceTranslations({}) as Translations;

/**
 * What a consent gate renders for its category.
 *
 * - `'granted'`: consent is given and the gate has mounted. Render the
 *   children.
 * - `'pending'`: consent is given but the gate has not mounted yet. Render
 *   nothing.
 * - `'denied'`: consent is not given. Render a placeholder with a grant
 *   action.
 * - `'policy-blocked'`: the policy prohibits this category. Render the
 *   policy message and no grant action.
 */
export type ConsentGateState =
	| 'granted'
	| 'pending'
	| 'denied'
	| 'policy-blocked';

/** The translated copy of a gate on one category. */
export interface ConsentGateCopy {
	/** Translated category title, falling back to the category name. */
	categoryTitle: string;
	/** Translated placeholder title with `{category}` filled in. */
	title: string | undefined;
	/** Translated grant-button label with `{category}` filled in. */
	actionLabel: string | undefined;
	/** Translated policy-blocked message, with the English fallback. */
	policyBlockedMessage: string;
}

/** The state, copy and grant action for one consent-gated category. */
export interface UseConsentGateResult extends ConsentGateCopy {
	/** What to render. See {@link ConsentGateState}. */
	state: ConsentGateState;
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
 * @internal
 */
export const resolveConsentGateCopy = function resolveConsentGateCopy(
	translations: Translations,
	category: AllConsentNames
): ConsentGateCopy {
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
 * The gate's copy and text direction for the active language. When a
 * language other than English has no `consentGate` wording and falls back
 * to the English templates, it pairs them with English category titles and
 * `dir="ltr"`, so English prose never wraps a right-to-left category name.
 *
 * @throws {Error} When called outside an `InthProvider`.
 * @internal
 */
export const useConsentGateCopy = function useConsentGateCopy(
	category: MaybeAccessor<AllConsentNames>
): Accessor<ConsentGateCopy & { dir: 'ltr' | 'rtl' }> {
	const context = useConsentContext();
	const translations = useTranslations();
	return createMemo(() => {
		const bundle = context.snapshot().translations;
		const language = bundle?.language;
		const isEnglish = !language || language.toLowerCase().startsWith('en');
		const rawGate = (
			bundle?.translations as
				| { consentGate?: { title?: string; actionButton?: string } }
				| undefined
		)?.consentGate;
		if (!(isEnglish || rawGate?.title || rawGate?.actionButton)) {
			return {
				...resolveConsentGateCopy(EN_FALLBACK_TRANSLATIONS, read(category)),
				dir: 'ltr' as const,
			};
		}
		return {
			...resolveConsentGateCopy(translations(), read(category)),
			dir: getTextDirection(language),
		};
	});
};

const operationHasTarget = function operationHasTarget(operation: string): {
	service: string;
	operation?: string;
} {
	const slash = operation.indexOf('/');
	return slash === -1
		? { service: operation }
		: {
				operation: operation.slice(slash + 1),
				service: operation.slice(0, slash),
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
	category: MaybeAccessor<AllConsentNames>
): () => void {
	const kernel = useKernel();
	const setActiveUI = useSetActiveUI();
	const grant = async () => {
		if (!(await grantConsentGateCategory(kernel, read(category)))) {
			setActiveUI('dialog');
		}
	};
	return () => {
		void grant();
	};
};

/**
 * What a consent gate on one category renders, with its translated copy
 * and an action that grants the category. Use it to build a custom
 * gate around an iframe or widget; the stock `ConsentGate` uses it too, so
 * a custom gate follows the same rules:
 *
 * - The state follows the category's effective permission, the value
 *   `useConsent(category)` returns.
 * - Granted content waits until the gate has mounted, so server HTML never
 *   contains it.
 *
 * It registers the category with the provider, so the consent dialog lists
 * it.
 *
 * @param category - The consent category the content needs, such as
 * `'marketing'`, or an accessor of it.
 * @returns An accessor of the state, the copy and the grant action.
 * @throws {Error} When called outside an `InthProvider`.
 * @example
 * ```tsx
 * const gate = useConsentGate('marketing');
 * <Switch>
 *   <Match when={gate().state === 'granted'}>{props.children}</Match>
 *   <Match when={gate().state === 'denied'}>
 *     <p>{gate().title}</p>
 *     <button type="button" onClick={gate().requestConsent}>
 *       {gate().actionLabel}
 *     </button>
 *   </Match>
 * </Switch>;
 * ```
 */
export const useConsentGate = function useConsentGate(
	category: MaybeAccessor<AllConsentNames>
): Accessor<UseConsentGateResult> {
	const context = useConsentContext();
	const kernelAllowed = useHas(() => read(category));
	const surface = useSessionSurface();
	const registerConsentCategories = useRegisterConsentCategories();
	const requestConsent = useGrantConsentGateCategory(category);
	const copy = useConsentGateCopy(category);
	const [mounted, setMounted] = createSignal(false);
	onSettled(() => {
		setMounted(true);
	});
	createEffect(
		() => read(category),
		(name) => {
			registerConsentCategories([name]);
		}
	);

	const allowed = createMemo(() => {
		// The kernel's grant stands while the session catches up: a banner tap
		// the page applied before the engine is in the kernel's snapshot before
		// the session records it. Reading only the session then would close
		// the gate for a moment and load its content again.
		if (kernelAllowed()) {
			return true;
		}
		const current = surface();
		if (!current) {
			return false;
		}
		const name = read(category);
		if (current.session.has(name)) {
			return true;
		}
		// Under per-operation granularity, Accept all and the operation
		// switches open the operation gates under `purpose:<category>`, not
		// the purpose gate itself. The category is allowed when every
		// operation switch under that purpose is open.
		const operations =
			current.envelope?.controls.filter(
				(control) =>
					control.kind === 'operation-switch' &&
					control.parent === `purpose:${name}` &&
					control.operation !== undefined
			) ?? [];
		return (
			operations.length > 0 &&
			operations.every((control) =>
				current.session.has(operationHasTarget(control.operation as string))
			)
		);
	});

	// A purpose the policy prohibits can never be granted, so the gate says
	// so and offers no action.
	const policyBlocked = createMemo(() => {
		const name = read(category);
		return (
			name !== 'necessary' &&
			context
				.snapshot()
				.gates?.get(`purpose:${name}`)
				?.reasons?.some((reason) => reason.kind === 'prohibited') === true
		);
	});

	return createMemo(() => {
		let state: ConsentGateState = policyBlocked() ? 'policy-blocked' : 'denied';
		if (allowed()) {
			state = mounted() ? 'granted' : 'pending';
		}
		const { dir: _dir, ...text } = copy();
		return { ...text, requestConsent, state };
	});
};
