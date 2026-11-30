/**
 * Mounting the IAB CMP for a runtime: wait until the kernel knows a
 * `cmpId` (from options or a hosted `/v1/consent/init`), then create the CMP with the
 * publisher's options. A runtime mounts it through the `mountIAB` module,
 * so a host that never configures IAB through the runtime ships none of
 * this.
 */
import type { ConsentKernel } from '../consent-kernel.model';
import { isProductionBuild } from '../libs/is-production';
import { runFSM } from '../libs/run-fsm';
import { openBannerWhenIABAsksAgain } from '../session/ask-again-iab';
import { createFSM } from '../vendor/xstate-fsm';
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
 * Tries a `createIAB` that threw gets, the first included. The same budget
 * and backoff as the init retry: a CMP that cannot mount after that has a
 * configuration problem time does not fix.
 */
const MAX_MOUNT_ATTEMPTS = 5;
const MOUNT_RETRY_BASE_MS = 1000;
const MOUNT_RETRY_MAX_MS = 30_000;

type IABMountOptions = Omit<ConsentRuntimeIABFactoryOptions, 'kernel'>;

const toDisposed = { target: 'disposed' } as const;

/**
 * One IAB mount. `idle` waits for the runner to exist, so the first check
 * can send. `watching` follows the kernel until it carries enough to
 * configure the CMP, `mounting` creates it, and `mounted` owns it. A
 * `createIAB` that throws waits in `backoff` before watching again, and
 * after the last attempt stays `failed`.
 */
const iabMountMachine = createFSM<
	{
		attempt: number;
		handle: ConsentRuntimeIABHandle | null;
		options: IABMountOptions | null;
	},
	| { type: 'watch' }
	| { type: 'ready'; options: IABMountOptions }
	| { type: 'mounted'; handle: ConsentRuntimeIABHandle }
	| { type: 'threw' }
	| { type: 'retry' }
	| { type: 'dispose' },
	Record<
		| 'backoff'
		| 'disposed'
		| 'failed'
		| 'idle'
		| 'mounted'
		| 'mounting'
		| 'watching',
		unknown
	>
>({
	context: { attempt: 0, handle: null, options: null },
	initial: 'idle',
	states: {
		backoff: { on: { dispose: toDisposed, retry: { target: 'watching' } } },
		disposed: {},
		failed: { on: { dispose: toDisposed } },
		idle: { on: { dispose: toDisposed, watch: { target: 'watching' } } },
		mounted: { on: { dispose: toDisposed } },
		mounting: {
			on: {
				dispose: toDisposed,
				mounted: ({ event }) => ({
					context: { handle: event.handle },
					target: 'mounted',
				}),
				threw: ({ context }) => ({
					context: { attempt: context.attempt + 1 },
					target:
						context.attempt + 1 >= MAX_MOUNT_ATTEMPTS ? 'failed' : 'backoff',
				}),
			},
		},
		watching: {
			on: {
				dispose: toDisposed,
				ready: ({ event }) => ({
					context: { options: event.options },
					target: 'mounting',
				}),
			},
		},
	},
});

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
	const mount = runFSM(iabMountMachine, {
		backoff: ({ context: { attempt } }, scope) => {
			const delay = Math.min(
				MOUNT_RETRY_BASE_MS * 2 ** (attempt - 1),
				MOUNT_RETRY_MAX_MS
			);
			scope.setTimeout(() => {
				mount.send({ type: 'retry' });
			}, delay);
		},
		mounted: ({ context: { handle } }, scope) => {
			if (!handle) {
				return;
			}
			// The runtime owns the kernel's active UI, so it opens the banner
			// when the CMP has to ask a returning visitor again.
			const stopAskingAgain = openBannerWhenIABAsksAgain(kernel, handle);
			onHandle(handle);
			scope.onExit(() => {
				stopAskingAgain();
				handle.dispose();
				onHandle(null);
			});
		},
		mounting: ({ context: { options } }) => {
			if (!options) {
				return;
			}
			// `createIAB` seeds the kernel synchronously; `watching` stopped
			// listening, so that commit does not mount a second CMP.
			let handle: ConsentRuntimeIABHandle;
			try {
				handle = createIAB({ ...options, kernel });
			} catch (error) {
				if (!isProductionBuild()) {
					console.warn('inth: the IAB CMP failed to mount.', error);
				}
				mount.send({ type: 'threw' });
				return;
			}
			mount.send({ handle, type: 'mounted' });
		},
		watching: (_snapshot, scope) => {
			const check = () => {
				const options = normalizeIABOptions(kernel, iab);
				if (options) {
					mount.send({ options, type: 'ready' });
				}
			};
			// A hosted backend can return `cmpId` and the GVL from
			// `/v1/consent/init`, so keep watching until the snapshot carries
			// enough to mount.
			scope.onExit(kernel.subscribe(check));
			check();
		},
	});
	mount.send({ type: 'watch' });
	return () => {
		mount.send({ type: 'dispose' });
	};
};
