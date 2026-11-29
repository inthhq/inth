/**
 * Mounting the IAB CMP for a runtime: wait until the kernel knows a
 * `cmpId` (from options or a hosted `/v1/consent/init`), then create the CMP with the
 * publisher's options. A runtime mounts it through the `mountIAB` module,
 * so a host that never configures IAB through the runtime ships none of
 * this.
 */
import type { ConsentKernel } from '../consent-kernel.model';
import { openBannerWhenIABAsksAgain } from '../session/ask-again-iab';
import type {
	ConsentRuntimeIABFactory,
	ConsentRuntimeIABFactoryOptions,
	ConsentRuntimeIABHandle,
	RuntimeIABOptions,
} from './consent-runtime.model';

/** Options for {@link mountRuntimeIAB}. */
export interface RuntimeIABMountOptions {
	/** `createIAB` from `@inth/sdk/iab`, or a lazy factory around it. */
	createIAB: ConsentRuntimeIABFactory;
	/** The runtime's `iab` option. */
	iab: Exclude<RuntimeIABOptions, false>;
	kernel: ConsentKernel;
	/** Called with the mounted handle, and with `null` once it is disposed. */
	onHandle: (handle: ConsentRuntimeIABHandle | null) => void;
}

interface TcfAdapterOptions {
	cmpId?: number;
	cmpVersion?: number;
	publisherCountryCode?: string;
	vendors?: number[];
	publisherRestrictions?: ConsentRuntimeIABFactoryOptions['publisherRestrictions'];
	additionalConsent?: ConsentRuntimeIABFactoryOptions['additionalConsent'];
}

const readTcfAdapterOptions = (
	snapshot: ReturnType<ConsentKernel['getSnapshot']>
): TcfAdapterOptions =>
	(snapshot.policy?.adapters?.find((a) => a.kind === 'iab-tcf')?.options as
		| TcfAdapterOptions
		| undefined) ?? {};

const parseCmpVersion = (
	value: number | string | undefined
): number | undefined => (typeof value === 'string' ? Number(value) : value);

const normalizeContractTwoIABOptions = function normalizeContractTwoIABOptions(
	snapshot: ReturnType<ConsentKernel['getSnapshot']>,
	iab: Exclude<RuntimeIABOptions, false>
): Omit<ConsentRuntimeIABFactoryOptions, 'kernel'> | null {
	const adapterOpts = readTcfAdapterOptions(snapshot);
	const cmpId = adapterOpts.cmpId ?? iab.cmpId;
	if (snapshot.policy === null && typeof cmpId !== 'number') {
		return null;
	}
	return {
		additionalConsent: adapterOpts.additionalConsent ?? iab.additionalConsent,
		cmpId: typeof cmpId === 'number' ? cmpId : 0,
		cmpVersion: adapterOpts.cmpVersion ?? parseCmpVersion(iab.cmpVersion),
		customVendors: iab.customVendors,
		gvl: iab.gvl ?? undefined,
		gvlUrl: iab.gvlUrl,
		isServiceSpecific: iab.isServiceSpecific,
		publisherCountryCode:
			adapterOpts.publisherCountryCode ?? iab.publisherCountryCode,
		publisherRestrictions:
			adapterOpts.publisherRestrictions ?? iab.publisherRestrictions,
		vendors: adapterOpts.vendors ?? iab.vendors,
	};
};

const normalizeIABOptions = function normalizeIABOptions(
	kernel: ConsentKernel,
	iab: RuntimeIABOptions | undefined
): Omit<ConsentRuntimeIABFactoryOptions, 'kernel'> | null {
	if (iab === false || !iab || iab.enabled === false) {
		return null;
	}
	const snapshot = kernel.getSnapshot();
	if (snapshot.contract === 2) {
		return normalizeContractTwoIABOptions(snapshot, iab);
	}
	const currentIab = snapshot.iab;
	const cmpId = iab.cmpId ?? currentIab?.cmpId;
	if (typeof cmpId !== 'number') {
		return null;
	}
	return {
		additionalConsent: iab.additionalConsent,
		cmpId,
		cmpVersion:
			typeof iab.cmpVersion === 'string'
				? Number(iab.cmpVersion)
				: iab.cmpVersion,
		customVendors: iab.customVendors ?? currentIab?.customVendors,
		gvl: iab.gvl ?? currentIab?.gvl ?? undefined,
		gvlUrl: iab.gvlUrl,
		isServiceSpecific: iab.isServiceSpecific,
		publisherCountryCode: iab.publisherCountryCode,
		publisherRestrictions: iab.publisherRestrictions,
		vendors: iab.vendors,
	};
};

/**
 * Mount the IAB CMP once the kernel carries enough to configure it.
 *
 * @returns Stops watching and disposes the CMP.
 */
export const mountRuntimeIAB = function mountRuntimeIAB({
	createIAB,
	iab,
	kernel,
	onHandle,
}: RuntimeIABMountOptions): () => void {
	let handle: ConsentRuntimeIABHandle | null = null;
	let stopAskingAgain: (() => void) | null = null;
	// `createIAB` seeds the kernel synchronously, which calls this listener
	// again before `handle` is set.
	let mounting = false;
	const mountWhenReady = function mountWhenReady() {
		if (handle || mounting) {
			return;
		}
		const iabOptions = normalizeIABOptions(kernel, iab);
		if (iabOptions) {
			mounting = true;
			try {
				handle = createIAB({ ...iabOptions, kernel });
			} finally {
				mounting = false;
			}
			// The runtime owns the kernel's active UI, so it opens the banner
			// when the CMP has to ask a returning visitor again.
			stopAskingAgain = openBannerWhenIABAsksAgain(kernel, handle);
			onHandle(handle);
		}
	};
	mountWhenReady();
	// A hosted backend can return `cmpId` and the GVL from `/v1/consent/init`, so keep
	// watching until the snapshot carries enough to mount.
	const unsubscribe = kernel.subscribe(mountWhenReady);
	return () => {
		unsubscribe();
		stopAskingAgain?.();
		stopAskingAgain = null;
		if (handle) {
			handle.dispose();
			handle = null;
			onHandle(null);
		}
	};
};
