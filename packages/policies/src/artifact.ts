/**
 * Compile inputs the spec names but leaves to the implementation (the
 * territory table, catalogue, purpose defaults, registered code config) and
 * the compiled artifact that `resolve` reads.
 */

import type {
	Activity,
	ActivityRule,
	SettingRow,
	Exception,
	Facts,
	Hash,
	Id,
	Interpretation,
	Interval,
	OperationKey,
	Pack,
	PackSource,
	ProjectConfig,
	Purpose,
	Raise,
	Release,
	Right,
	Service,
	Territory,
	Tighten,
	Vendor,
} from './types';

/** Containment: each territory lists the territories that directly contain it. */
export interface TerritoryTable {
	parents: Readonly<Record<Territory, readonly Territory[]>>;
}

export interface CatalogueOperation {
	purpose?: Purpose;
	facts?: Facts;
}

/** A catalogue option with finite partitions (§10.3). */
export interface CatalogueOption {
	/** Facts per option value (the value is matched as a string). */
	values: Readonly<Record<string, Facts>>;
	/** Helper versions that set this option themselves, making it `enforced`. */
	enforcedBy?: readonly string[];
}

export interface CatalogueEntry {
	id: Id;
	vendor: Id;
	purpose: Purpose;
	alsoServes?: readonly Purpose[];
	/** Facts of the base operation. */
	facts?: Facts;
	operations?: Readonly<Record<Id, CatalogueOperation>>;
	options?: Readonly<Record<string, CatalogueOption>>;
	/** Native framework mappings; `gcm` lists each Consent Mode type's consumers. */
	frameworks?: {
		gcm?: Readonly<
			Record<string, readonly { operation: Id; suppressedBy?: string }[]>
		>;
	};
}

export interface Catalogue {
	entries: Readonly<Record<Id, CatalogueEntry>>;
}

export type PurposeDefaults = Readonly<Record<Purpose, Facts>>;

/** Code-held configuration registered at build (D9, §10.5). */
export interface RegisteredCodeConfig {
	services?: readonly Service[];
	vendors?: readonly Vendor[];
	tighten?: readonly Tighten[];
	wording?: ProjectConfig['wording'];
	wordingOverrides?: ProjectConfig['wordingOverrides'];
	adapters?: ProjectConfig['adapters'];
	presentation?: ProjectConfig['presentation'];
	/** Helper version per helper-built service id; decides `enforced` options. */
	helpers?: Readonly<Record<Id, { subpath: string; version: string }>>;
}

export interface ReleaseBundle {
	release: Release;
	/** Every pack the release names. */
	packs: readonly Pack[];
	territories: TerritoryTable;
	catalogue: Catalogue;
	purposeDefaults: PurposeDefaults;
}

/** An activity rule after includes and implements, tagged with its activity. */
export interface CompiledRule extends Omit<
	ActivityRule,
	'exceptions' | 'raises'
> {
	activity: Activity;
	exceptions: readonly Exception[];
	raises: readonly Raise[];
}

/** A pack after includes and implements, with qualified row ids. */
export interface CompiledPack {
	id: Id;
	kind: Pack['kind'];
	authority?: string;
	appliesTo: readonly Territory[];
	effective: Interval;
	notCoverable?: boolean;
	interpretations: readonly Interpretation[];
	rules: readonly CompiledRule[];
	rights: readonly Right[];
	settings: readonly SettingRow[];
	terms?: Pack['terms'];
	sources: Readonly<Record<Id, PackSource>>;
	/** Templates this pack implements or includes, directly or not. */
	templates: readonly Id[];
}

/** One site operation with its fact sources, before attestations (§3). */
export interface CompiledOperation {
	key: OperationKey;
	service: Id;
	/** Local operation id; null for the base operation. */
	operation: Id | null;
	vendor: Id;
	purpose: Purpose;
	alsoServes: readonly Purpose[];
	/** Neither the service nor the operation comes from the catalogue. */
	custom: boolean;
	catalogue: Facts;
	enforcedOptions: Facts;
	declaredOptions: Facts;
	serviceFacts: Facts;
	operationFacts: Facts;
}

export interface Artifact {
	digest: Hash;
	engine: string;
	release: Hash;
	ageBounds: readonly number[];
	territories: TerritoryTable;
	coverage: Release['coverage'];
	packs: Readonly<Record<Id, CompiledPack>>;
	catalogue: Catalogue;
	purposeDefaults: PurposeDefaults;
	/** Dashboard config merged with registered code config (§10.5). */
	config: ProjectConfig;
	/** The registered code config, so the digest covers helper versions. */
	codeConfig: RegisteredCodeConfig | null;
	operations: readonly CompiledOperation[];
}

/**
 * The place and its ancestors, nearest first, with their containment
 * distance. Ties at one distance are in code-unit order.
 */
export const ancestors = function ancestors(
	table: TerritoryTable,
	place: Territory
): { territory: Territory; distance: number }[] {
	const seen = new Map<Territory, number>([[place, 0]]);
	let frontier = [place];
	let distance = 0;
	while (frontier.length > 0) {
		distance += 1;
		const next: Territory[] = [];
		for (const territory of frontier) {
			for (const parent of table.parents[territory] ?? []) {
				if (!seen.has(parent)) {
					seen.set(parent, distance);
					next.push(parent);
				}
			}
		}
		frontier = next;
	}
	return [...seen.entries()]
		.map(([territory, d]) => ({ distance: d, territory }))
		.sort((a, b) => {
			if (a.distance !== b.distance) {
				return a.distance - b.distance;
			}
			if (a.territory === b.territory) {
				return 0;
			}
			return a.territory < b.territory ? -1 : 1;
		});
};

/**
 * Containment distance from `place` to `territory`, or null when it isn't
 * contained. `world` contains every place, including a null one (§10.10).
 */
export const containmentDistance = function containmentDistance(
	table: TerritoryTable,
	place: Territory | null,
	territory: Territory | 'world'
): number | null {
	if (territory === 'world') {
		return Number.POSITIVE_INFINITY;
	}
	if (place === null) {
		return null;
	}
	const found = ancestors(table, place).find((a) => a.territory === territory);
	return found ? found.distance : null;
};

export const contains = function contains(
	table: TerritoryTable,
	outer: Territory | 'world',
	inner: Territory | null
): boolean {
	return containmentDistance(table, inner, outer) !== null;
};

/** Two territories overlap when one contains the other or they share a descendant. */
export const territoriesOverlap = function territoriesOverlap(
	table: TerritoryTable,
	a: Territory,
	b: Territory
): boolean {
	if (contains(table, a, b) || contains(table, b, a)) {
		return true;
	}
	const all = new Set([...Object.keys(table.parents), a, b]);
	for (const t of all) {
		if (contains(table, a, t) && contains(table, b, t)) {
			return true;
		}
	}
	return false;
};
