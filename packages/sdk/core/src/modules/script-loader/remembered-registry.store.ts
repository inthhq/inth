/**
 * The last script registry list this browser received for one backend,
 * kept so the loader can use it when `/v1/consent/init` fails.
 *
 * It is an availability measure for honest failures, such as an outage, a
 * rate limit or a network that drops the request: any script on the origin
 * can edit storage, so it is no defence against code already on the page.
 * The loader reads it exactly as it reads a fresh list, so an entry it
 * cannot check still loads nothing, and the browser still checks each
 * file's hash.
 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const entryCount = (map: unknown): number =>
	isRecord(map) ? Object.keys(map).length : 0;

/**
 * Whether an answer's registry says the backend could not read it
 * (`unavailable`), with no entry beside it: empty maps count as none. A
 * list with at least one entry beside it wins.
 *
 * @internal
 */
export const isRegistryUnavailable = (registry: unknown): boolean =>
	isRecord(registry) &&
	registry.unavailable === true &&
	entryCount(registry.sources) + entryCount(registry.files) === 0 &&
	!(Array.isArray(registry.load) && registry.load.length > 0);

/**
 * Whether an init failure means the browser never received a usable
 * `/v1/consent/init` answer (transport failure, unreadable payload, or
 * unsupported contract), rather than an authoritative backend response whose
 * policy failed to resolve (`insufficient-inputs` or `invalid-configuration`).
 *
 * @internal
 */
export const isUnreadableInitFailure = (
	resolution: { readonly reason?: string; readonly status: string } | undefined
): boolean =>
	resolution?.status === 'failed' &&
	resolution.reason !== 'insufficient-inputs' &&
	resolution.reason !== 'invalid-configuration';

/**
 * Keeps `memory` in sync with `/v1/consent/init` answers: each authoritative
 * answer replaces the remembered list (and a list-less one forgets it, so
 * turning the registry off takes effect), while unreadable failures and
 * unavailable answers leave the stored list alone. A non-null list is stored
 * only once the visitor has made an explicit choice.
 *
 * @internal
 */
export const createRegistryRememberer = (
	memory: RegistryMemory
): ((snapshot: {
	readonly contract?: number;
	readonly explicitChoice: unknown;
	readonly policyPending: boolean;
	readonly resolution?: { readonly reason?: string; readonly status: string };
	readonly scriptRegistry: unknown;
	readonly session?: { readonly status?: string } | null;
}) => void) => {
	let remembered: unknown = Symbol('nothing remembered yet');
	return (snapshot) => {
		if (
			snapshot.policyPending ||
			(snapshot.contract === 2 && snapshot.session?.status !== 'ready') ||
			(snapshot.scriptRegistry === null &&
				isUnreadableInitFailure(snapshot.resolution)) ||
			snapshot.scriptRegistry === remembered ||
			isRegistryUnavailable(snapshot.scriptRegistry) ||
			(snapshot.scriptRegistry !== null && snapshot.explicitChoice === null)
		) {
			return;
		}
		remembered = snapshot.scriptRegistry;
		memory.write(snapshot.scriptRegistry);
	};
};

/**
 * How long a remembered list is used. Long enough to ride out an outage
 * over a weekend; short enough that a visitor whose `/v1/consent/init`
 * keeps failing falls back to the vendor's URLs, as without a list,
 * instead of keeping a list the registry may have changed. A version the
 * registry has rejected since does not load either way: the registry
 * answers its URL with an error, and the hash stops any other bytes.
 */
export const REMEMBERED_REGISTRY_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Followed by the backend's absolute `projectUrl`. */
export const REMEMBERED_REGISTRY_KEY_PREFIX = 'inth-script-registry:v1:';

/**
 * The most a stored list may take, in characters. A list for every
 * integration with a few files is about 30 KB; anything far past that is
 * not one the backend sent, and is refused on read and not written.
 */
export const REMEMBERED_REGISTRY_MAX_LENGTH = 256 * 1024;

/** One backend's remembered list. */
export interface RegistryMemory {
	/**
	 * The list as `/v1/consent/init` carried it, or `undefined` with none
	 * usable.
	 */
	read: () => unknown;
	/** Remember `registry`, or forget the list when it is not an object. */
	write: (registry: unknown) => void;
}

const storage = (): Storage | undefined => {
	try {
		return globalThis.localStorage ?? undefined;
	} catch {
		// A sandboxed frame or blocked storage throws on access.
		return undefined;
	}
};

/**
 * The remembered list of the backend at `projectUrl`, kept apart from every
 * other backend's on the same origin. `undefined` without a backend URL or
 * a document.
 *
 * @param projectUrl - The runtime's `projectUrl`, as the page gives it.
 * @param now - The clock, for tests.
 * @internal
 */
export const rememberedRegistry = function rememberedRegistry(
	projectUrl: string | undefined,
	now: () => number = Date.now
): RegistryMemory | undefined {
	if (!projectUrl || typeof document === 'undefined') {
		return undefined;
	}
	let backend: string;
	try {
		backend = new URL(projectUrl, document.baseURI).href;
	} catch {
		return undefined;
	}
	const key = `${REMEMBERED_REGISTRY_KEY_PREFIX}${backend}`;
	const forget = (): void => {
		try {
			storage()?.removeItem(key);
		} catch {
			// Nothing to forget where nothing could be kept.
		}
	};
	return {
		read() {
			let raw: string | null | undefined;
			try {
				raw = storage()?.getItem(key);
			} catch {
				raw = undefined;
			}
			if (!raw) {
				return undefined;
			}
			let stored: unknown = null;
			if (raw.length <= REMEMBERED_REGISTRY_MAX_LENGTH) {
				try {
					stored = JSON.parse(raw);
				} catch {
					stored = null;
				}
			}
			const { registry, savedAt, v } = isRecord(stored) ? stored : {};
			const age = typeof savedAt === 'number' ? now() - savedAt : Number.NaN;
			if (
				v !== 1 ||
				!isRecord(registry) ||
				!(age >= 0 && age <= REMEMBERED_REGISTRY_MAX_AGE_MS)
			) {
				forget();
				return undefined;
			}
			return registry;
		},
		write(registry) {
			if (!isRecord(registry)) {
				forget();
				return;
			}
			const { files, keys, sources } = registry;
			const storedRegistry: Record<string, unknown> = { files, sources };
			if (keys !== undefined) {
				storedRegistry.keys = keys;
			}
			const value = JSON.stringify({
				registry: storedRegistry,
				savedAt: now(),
				v: 1,
			});
			if (value.length > REMEMBERED_REGISTRY_MAX_LENGTH) {
				forget();
				return;
			}
			try {
				storage()?.setItem(key, value);
			} catch {
				// Full or blocked storage: drop any older list so a failed write
				// cannot leave an obsolete allowed entry behind a refusal.
				forget();
			}
		},
	};
};
