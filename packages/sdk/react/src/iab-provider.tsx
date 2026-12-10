'use client';

import type {
	ConsentKernel,
	GlobalVendorList,
	KernelIABState,
	NonIABVendor,
} from '@inth/sdk/engine';
import { createSessionIAB } from '@inth/sdk/iab';
import type { CreateSessionIABOptions, IABHandle } from '@inth/sdk/iab';
import {
	consentMaxDaysFromPolicy,
	openBannerWhenIABAsksAgain,
} from '@inth/sdk/session';
import {
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';

import { KernelContext } from './context';
import { IABContext } from './context/iab-context';
import type { IABContextValue } from './context/iab-context';
import { useCommittedRef } from './hooks/use-committed-ref';
import { markIABProviderLoaded } from './hooks/use-iab-policy-guard';

// The standard surfaces throw for an IAB policy in an app without IAB;
// an app that loads this module renders IAB itself.
markIABProviderLoaded();

export interface ReactIABState extends KernelIABState {
	config: {
		enabled: boolean;
		cmpId: number | null;
	};
	isLoadingGVL: boolean;
	nonIABVendors: NonIABVendor[];
	preferenceCenterTab: 'purposes' | 'vendors';
	setPreferenceCenterTab: (tab: 'purposes' | 'vendors') => void;
	setVendorConsent: (vendorId: string | number, value: boolean) => void;
	setVendorLegitimateInterest: (
		vendorId: string | number,
		value: boolean
	) => void;
	setPurposeConsent: (purposeId: number, value: boolean) => void;
	setPurposeLegitimateInterest: (purposeId: number, value: boolean) => void;
	/** Object to a purpose's legitimate interest, for it and its vendors. */
	setPurposeObjection: (purposeId: number, objected: boolean) => void;
	setSpecialFeatureOptIn: (featureId: number, value: boolean) => void;
	/** Set consent for a Google ad tech provider (Additional Consent). */
	setAdTechProviderConsent: (providerId: number, value: boolean) => void;
	acceptAll: () => void;
	rejectAll: () => void;
	save: () => Promise<void>;
}

interface KernelSelection {
	kernel: ConsentKernel;
}

interface QueuedIABAction {
	selection: KernelSelection;
	run: (handle: IABHandle) => void;
	cancel: () => void;
}

const useKernelSelection = function useKernelSelection(
	kernel: ConsentKernel
): KernelSelection {
	const [selection, setSelection] = useState<KernelSelection>(() => ({
		kernel,
	}));
	if (selection.kernel === kernel) {
		return selection;
	}
	const next = { kernel };
	setSelection(next);
	return next;
};

const narrowInitialGvl = (
	gvl: GlobalVendorList,
	vendors: readonly number[] | undefined
): GlobalVendorList => {
	if (!vendors?.length) {
		return gvl;
	}
	const allowed = new Set(vendors.map(String));
	const filtered: GlobalVendorList['vendors'] = {};
	for (const [id, vendor] of Object.entries(gvl.vendors ?? {})) {
		if (allowed.has(id)) {
			filtered[id as unknown as number] = vendor;
		}
	}
	return { ...gvl, vendors: filtered };
};

export interface IABProviderProps extends Omit<
	CreateSessionIABOptions,
	'kernel' | 'session' | 'gvl'
> {
	children: ReactNode;
	/** CMP ID; optional when the policy's `iab-tcf` adapter supplies it. */
	cmpId?: number;
	gvl?: GlobalVendorList | null;
}

export const IABProvider = ({ children, ...options }: IABProviderProps) => {
	const kernel = useContext(KernelContext);
	if (!kernel) {
		throw new Error(
			'IABProvider: no kernel in context. Wrap with <InthProvider options={...}> first.'
		);
	}

	const [requestedTab, setRequestedTab] = useState<
		'purposes' | 'vendors' | null
	>(null);
	const [requestedTabVersion, setRequestedTabVersion] = useState(0);
	const tab = requestedTab ?? 'purposes';
	const setTab = useCallback((next: 'purposes' | 'vendors') => {
		setRequestedTab(next);
		setRequestedTabVersion((version) => version + 1);
	}, []);
	const selection = useKernelSelection(kernel);
	const committedSelectionRef = useCommittedRef(selection);
	const [mountedHandle, setMountedHandle] = useState<{
		handle: IABHandle;
		selection: KernelSelection;
	} | null>(null);
	const handle =
		mountedHandle?.selection === selection ? mountedHandle.handle : null;
	const optionsRef = useRef(options);
	const handleRef = useRef<{
		handle: IABHandle;
		selection: KernelSelection;
	} | null>(null);
	const retiredRef = useRef(new WeakSet<KernelSelection>());
	const queuedRef = useRef<QueuedIABAction[]>([]);
	const mountedRef = useRef(false);
	const closedRef = useRef(false);

	useEffect(() => {
		optionsRef.current = options;
	}, [options]);

	useEffect(() => {
		mountedRef.current = true;
		closedRef.current = false;
		return () => {
			mountedRef.current = false;
			queueMicrotask(() => {
				if (mountedRef.current) {
					return;
				}
				closedRef.current = true;
				for (const action of queuedRef.current.splice(0)) {
					action.cancel();
				}
			});
		};
	}, []);

	useEffect(() => {
		const retired = retiredRef.current;
		retired.delete(selection);
		if (selection.kernel.getSnapshot().externalPermissions) {
			return;
		}
		const next = createSessionIAB({
			...optionsRef.current,
			kernel: selection.kernel,
		});
		// This provider owns the handle, so it opens the banner when the CMP
		// has to ask a returning visitor again. A site's own banner that reads
		// the active UI opens with it.
		const stopAskingAgain = openBannerWhenIABAsksAgain(selection.kernel, next);
		handleRef.current = { handle: next, selection };
		setMountedHandle({ handle: next, selection });
		const queued = queuedRef.current;
		queuedRef.current = [];
		for (const action of queued) {
			if (action.selection === selection) {
				action.run(next);
			} else {
				action.cancel();
			}
		}
		return () => {
			stopAskingAgain();
			handleRef.current = null;
			retired.add(selection);
			next.dispose();
		};
	}, [selection]);

	const run = useCallback<NonNullable<IABContextValue['run']>>(
		(action) => {
			const stale = committedSelectionRef.current !== selection;
			const { current } = handleRef;
			if (!stale && current?.selection === selection) {
				return Promise.resolve(action(current.handle));
			}
			const pending = new Promise<void>((resolve, reject) => {
				if (selection.kernel.getSnapshot().externalPermissions) {
					reject(
						new Error(
							'Consent is managed by an external CMP. Open its preferences instead.'
						)
					);
					return;
				}
				const cancel = () =>
					reject(
						new DOMException(
							'IAB provider unmounted or switched to another consent kernel.',
							'AbortError'
						)
					);
				if (stale || closedRef.current || retiredRef.current.has(selection)) {
					cancel();
					return;
				}
				queuedRef.current.push({
					cancel,
					run: async (mounted) => {
						try {
							await action(mounted);
							resolve();
						} catch (error) {
							reject(error);
						}
					},
					selection,
				});
			});
			// oxlint-disable-next-line promise/prefer-await-to-then
			pending.catch(() => {
				// Observed by the caller when it awaits.
			});
			return pending;
		},
		[committedSelectionRef, selection]
	);

	const initialGvl = useMemo(() => {
		if (options.gvl === undefined || options.gvl === null) {
			return options.gvl;
		}
		return narrowInitialGvl(options.gvl, options.vendors);
	}, [options.gvl, options.vendors]);

	const value = useMemo<IABContextValue>(
		() => ({
			customVendors: options.customVendors,
			filtered: Boolean(options.vendors?.length),
			handle,
			initialCmpId: options.cmpId,
			initialGvl,
			publisherRestrictions: options.publisherRestrictions,
			requestedTab,
			requestedTabVersion,
			run,
			setTab,
			tab,
			vendors: options.vendors,
		}),
		[
			handle,
			requestedTab,
			requestedTabVersion,
			run,
			setTab,
			tab,
			options.vendors,
			options.customVendors,
			options.cmpId,
			initialGvl,
			options.publisherRestrictions,
		]
	);

	return <IABContext.Provider value={value}>{children}</IABContext.Provider>;
};

const EMPTY_RECORD = Object.freeze({});
const EMPTY_CUSTOM_VENDORS: NonIABVendor[] = [];
const EMPTY_RESTRICTIONS: NonNullable<KernelIABState['publisherRestrictions']> =
	[];

const buildFallbackIABState = (
	snapshot: ReturnType<ConsentKernel['getSnapshot']>,
	iabContext: IABContextValue | null
): Readonly<KernelIABState> | null => {
	if (!iabContext) {
		return null;
	}
	const tcfAdapter = snapshot.policy?.adapters?.find(
		(adapter) => adapter.kind === 'iab-tcf'
	);
	if (!tcfAdapter) {
		return null;
	}
	const adapterCmpId =
		typeof tcfAdapter.options?.cmpId === 'number'
			? tcfAdapter.options.cmpId
			: null;
	const cmpId = iabContext.initialCmpId ?? adapterCmpId;
	const disabled = iabContext.initialGvl === null;
	const gvl = disabled ? null : (iabContext.initialGvl ?? null);
	return Object.freeze({
		adTechProviderConsents: EMPTY_RECORD,
		adTechProviders: undefined,
		authority: null,
		cmpId,
		consentMaxDays: consentMaxDaysFromPolicy(snapshot.policy),
		customVendors: iabContext.customVendors ?? EMPTY_CUSTOM_VENDORS,
		enabled: !disabled,
		gvl,
		publisherRestrictions:
			iabContext.publisherRestrictions ?? EMPTY_RESTRICTIONS,
		purposeConsents: EMPTY_RECORD,
		purposeLegitimateInterests: EMPTY_RECORD,
		specialFeatureOptIns: EMPTY_RECORD,
		tcString: null,
		vendorConsents: EMPTY_RECORD,
		vendorLegitimateInterests: EMPTY_RECORD,
	});
};

const sameIABState = (
	prev: Readonly<KernelIABState>,
	next: Readonly<KernelIABState>
): boolean =>
	prev.enabled === next.enabled &&
	prev.cmpId === next.cmpId &&
	prev.gvl === next.gvl &&
	prev.gvlReference === next.gvlReference &&
	prev.tcString === next.tcString &&
	prev.authority === next.authority &&
	prev.customVendors === next.customVendors &&
	prev.publisherRestrictions === next.publisherRestrictions &&
	prev.purposeConsents === next.purposeConsents &&
	prev.purposeLegitimateInterests === next.purposeLegitimateInterests &&
	prev.vendorConsents === next.vendorConsents &&
	prev.vendorLegitimateInterests === next.vendorLegitimateInterests &&
	prev.specialFeatureOptIns === next.specialFeatureOptIns &&
	prev.adTechProviders === next.adTechProviders &&
	prev.adTechProviderConsents === next.adTechProviderConsents &&
	prev.askAgain === next.askAgain &&
	prev.consentMaxDays === next.consentMaxDays;

export const useIAB = function useIAB(): ReactIABState | null {
	const kernel = useContext(KernelContext);
	const iabContext = useContext(IABContext);
	if (!kernel) {
		throw new Error(
			'useIAB must be used within <InthProvider options={...}> from @inth/react'
		);
	}

	const handle = iabContext?.handle ?? null;
	const subscribeIAB = useCallback(
		(listener: () => void) => {
			const unsubHandle = handle?.subscribe?.(listener);
			const unsubKernel = kernel.subscribe(listener);
			return () => {
				unsubHandle?.();
				unsubKernel();
			};
		},
		[handle, kernel]
	);
	const cachedStateRef = useRef<Readonly<KernelIABState> | null>(null);
	const getIABSnapshot = useCallback((): Readonly<KernelIABState> | null => {
		const next =
			handle?.getState?.() ??
			buildFallbackIABState(kernel.getSnapshot(), iabContext);
		const prev = cachedStateRef.current;
		if (prev && next && sameIABState(prev, next)) {
			return prev;
		}
		cachedStateRef.current = next;
		return next;
	}, [handle, iabContext, kernel]);

	const serverState = useMemo(
		() => buildFallbackIABState(kernel.getServerSnapshot(), iabContext),
		[iabContext, kernel]
	);
	const getServerIABSnapshot = useCallback(
		(): Readonly<KernelIABState> | null => serverState,
		[serverState]
	);

	const iab = useSyncExternalStore(
		subscribeIAB,
		getIABSnapshot,
		getServerIABSnapshot
	);

	return useMemo(() => {
		if (!iab) {
			return null;
		}
		const noop = () => {
			// Intentionally empty.
		};
		const deferred =
			iabContext?.run ??
			((action: (mounted: IABHandle) => void | Promise<void>) =>
				handle ? Promise.resolve(action(handle)) : Promise.resolve());
		const act =
			<Args extends unknown[]>(
				method: (mounted: IABHandle) => (...args: Args) => void
			) =>
			(...args: Args) => {
				void deferred((mounted) => method(mounted)(...args));
			};

		return {
			...iab,
			acceptAll: act((mounted) => mounted.acceptAll),
			config: {
				cmpId: iab.cmpId,
				enabled: iab.enabled,
			},
			customVendors: iabContext?.customVendors ?? iab.customVendors,
			gvlReference:
				iab.gvlReference && iabContext?.filtered
					? { ...iab.gvlReference, summary: undefined }
					: iab.gvlReference,
			isLoadingGVL: iab.enabled && !iab.gvl,
			nonIABVendors: iabContext?.customVendors ?? iab.customVendors,
			preferenceCenterTab: iabContext?.tab ?? 'purposes',
			rejectAll: act((mounted) => mounted.rejectAll),
			save: () => deferred((mounted) => mounted.save()),
			setAdTechProviderConsent: act(
				(mounted) => mounted.setAdTechProviderConsent
			),
			setPreferenceCenterTab: iabContext?.setTab ?? noop,
			setPurposeConsent: act((mounted) => mounted.setPurposeConsent),
			setPurposeLegitimateInterest: act(
				(mounted) => mounted.setPurposeLegitimateInterest
			),
			setPurposeObjection: act((mounted) => mounted.setPurposeObjection),
			setSpecialFeatureOptIn: act((mounted) => mounted.setSpecialFeatureOptIn),
			setVendorConsent: act((mounted) => mounted.setVendorConsent),
			setVendorLegitimateInterest: act(
				(mounted) => mounted.setVendorLegitimateInterest
			),
		};
	}, [handle, iab, iabContext]);
};

export type { CreateSessionIABOptions as CreateIABOptions, IABHandle };
