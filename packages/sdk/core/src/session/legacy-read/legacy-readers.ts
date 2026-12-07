/**
 * The legacy v3 / c15t record readers (`record-storage.store` and the
 * codecs it decodes through, about 31 KB) as a chunk of their own.
 *
 * A first visit stores no legacy record, so the session engine never needs
 * them there. Every reader call on the engine's path checks first, with one
 * read of `document.cookie` and `localStorage`, whether a name they decode
 * holds anything. With nothing stored the readers would find nothing, and
 * the caller goes on without them. With something stored the caller loads
 * them before it reads: the session runtime before it hydrates and inits,
 * the session kernel before it creates the session.
 *
 * Writing the v3 copy of the record needs none of this: its encoder
 * (`envelope-encode.model.ts`) holds its own copy of the wire codes.
 *
 * @internal
 */
import type { StorageConfig } from '../../libs/cookie';
import { readCookieValueFromHeader } from '../../libs/cookie/read-cookie-value-from-header';
import {
	isRecordV4CookieValue,
	isRecordV4JsonValue,
	resolveRecordKey,
	resolveStorageKeys,
	storageKeyFamilies,
} from '../../libs/storage-keys';
import type { StorageKeyFamily } from '../../libs/storage-keys';
import type * as RecordStorage from './record-storage.store';

/** The reader module. @internal */
export type LegacyReaders = typeof RecordStorage;

/** A family name a legacy reader decodes. @internal */
export type LegacyName = keyof Pick<
	StorageKeyFamily,
	'consent' | 'cookieMiss' | 'epoch' | 'optOut' | 'optOutCategories' | 'vendors'
>;

/**
 * The names a legacy record is read from. A clear epoch alone voids
 * records and holds none, so it is left out.
 */
export const LEGACY_RECORD_NAMES: readonly LegacyName[] = [
	'consent',
	'cookieMiss',
	'vendors',
	'optOut',
	'optOutCategories',
];

/**
 * Whether any of `names`, in any key family, holds a cookie or a
 * localStorage entry. An unreadable cookie jar or storage counts as
 * holding one, and the readers decide.
 *
 * @internal
 */
export const hasLegacyNames = function hasLegacyNames(
	storageConfig: StorageConfig | undefined,
	names: readonly LegacyName[] = LEGACY_RECORD_NAMES
): boolean {
	const recordKey = resolveRecordKey(storageConfig);
	const keys = storageKeyFamilies(resolveStorageKeys(storageConfig)).flatMap(
		(family) => names.map((name) => family[name])
	);
	try {
		const cookies = document.cookie;
		if (
			keys.some((key) => {
				const value = readCookieValueFromHeader(cookies, key);
				return (
					value !== undefined &&
					!(key === recordKey && isRecordV4CookieValue(value))
				);
			})
		) {
			return true;
		}
		return keys.some((key) => {
			const value = window.localStorage.getItem(key);
			return (
				value !== null && !(key === recordKey && isRecordV4JsonValue(value))
			);
		});
	} catch {
		return true;
	}
};

/**
 * The subject id of a v3 consent record as this SDK writes it (compact
 * `v=3&sid=…` or JSON), read without validating the rest. Only for telling
 * this SDK's own copy apart: anything it can't read yields `undefined`,
 * and the caller loads the readers. Throws on JSON it can't parse.
 *
 * @internal
 */
export const v3SubjectOf = function v3SubjectOf(
	value: string | null | undefined
): string | undefined {
	if (value === null || value === undefined) {
		return undefined;
	}
	if (value.startsWith('v=3&')) {
		const sid = value
			.split('&')
			.find((field) => field.startsWith('sid='))
			?.slice('sid='.length);
		return sid === undefined ? undefined : decodeURIComponent(sid);
	}
	const parsed = JSON.parse(value) as {
		subject?: { subjectId?: unknown };
		version?: unknown;
	} | null;
	const subjectId = parsed?.version === 3 ? parsed.subject?.subjectId : null;
	return typeof subjectId === 'string' ? subjectId : undefined;
};

/** Loads the readers once and keeps them for synchronous callers. @internal */
export interface LegacyReadersLoader {
	/** The readers, once loaded. */
	module?: LegacyReaders;
	/** Starts the load, or joins the one in flight. A failed load can be retried. */
	load: () => Promise<LegacyReaders>;
}

/**
 * @param importReaders - Imports `record-storage.store.ts`.
 * @internal
 */
export const createLegacyReadersLoader = function createLegacyReadersLoader(
	importReaders: () => Promise<LegacyReaders>
): LegacyReadersLoader {
	let loading: Promise<LegacyReaders> | undefined;
	const loader: LegacyReadersLoader = {
		load() {
			loading ??= (async () => {
				try {
					loader.module = await importReaders();
					return loader.module;
				} catch (error) {
					loading = undefined;
					throw error;
				}
			})();
			return loading;
		},
	};
	return loader;
};

/** The page's loader: the readers as their own chunk. @internal */
export const legacyReaders = createLegacyReadersLoader(
	() => import('./record-storage.store')
);

/**
 * Starts loading the readers for a later synchronous read. A failed load
 * leaves them unloaded, and the next call tries again.
 *
 * @internal
 */
export const preloadLegacyReaders =
	async function preloadLegacyReaders(): Promise<void> {
		try {
			await legacyReaders.load();
		} catch {
			// A later caller loads them again.
		}
	};
