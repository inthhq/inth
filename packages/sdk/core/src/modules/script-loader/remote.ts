import { runsAtManifestLevel } from '@inth/sdk-schema/types';

import type { Script } from '../../libs/script-loader/script.model';
import { isCategoryCondition } from './category-condition';

export interface RemoteEntry {
	id: string;
	integration: string;
	manifest: Readonly<Record<string, unknown>>;
}

export interface RemoteEntryProblem {
	id: string;
	message: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

export const readRemoteEntries = function readRemoteEntries(
	load: unknown,
	level: number
): {
	entries: RemoteEntry[];
	problems: RemoteEntryProblem[];
} {
	const entries: RemoteEntry[] = [];
	const problems: RemoteEntryProblem[] = [];
	if (!Array.isArray(load)) {
		return { entries, problems };
	}
	const seen = new Set<string>();
	for (const entry of load) {
		const id = isRecord(entry) && typeof entry.id === 'string' ? entry.id : '';
		if (
			!(
				isRecord(entry) &&
				id &&
				typeof entry.integration === 'string' &&
				isRecord(entry.manifest)
			)
		) {
			problems.push({
				id,
				message: `The Inth server sent a remote script without an id, an integration and a manifest, so it does not load.`,
			});
			continue;
		}
		if (!runsAtManifestLevel(entry.manifest, level)) {
			problems.push({
				id,
				message: `The Inth server sent remote script ${id}, whose manifest requires runtime level ${JSON.stringify(entry.manifest.requires)}; this SDK runs level ${level}, so it does not load. Update the SDK to load it.`,
			});
			continue;
		}
		if (!isCategoryCondition(entry.manifest.category)) {
			problems.push({
				id,
				message: `The Inth server sent remote script ${id} with a category Inth does not know, so it does not load.`,
			});
			continue;
		}
		if (entry.manifest.vendor !== id) {
			problems.push({
				id,
				message: `The Inth server sent remote script ${id} with a manifest for ${String(entry.manifest.vendor)}, so it does not load.`,
			});
			continue;
		}
		if (seen.has(id)) {
			problems.push({
				id,
				message: `The Inth server sent remote script ${id} twice; only the first loads.`,
			});
			continue;
		}
		seen.add(id);
		entries.push({
			id,
			integration: entry.integration,
			manifest: entry.manifest,
		});
	}
	return { entries, problems };
};

/** Stand-in Script for category registration and vendor disclosures before the manifest runtime loads. Never mounted. */
export const remoteDeclaration = function remoteDeclaration(
	entry: RemoteEntry
): Script {
	const { category, vendorDetails } = entry.manifest;
	const details =
		isRecord(vendorDetails) &&
		typeof vendorDetails.name === 'string' &&
		typeof vendorDetails.privacyPolicyUrl === 'string'
			? (vendorDetails as unknown as Script['vendorDetails'])
			: undefined;
	const declaration: Script = {
		callbackOnly: true,
		category: category as NonNullable<Script['category']>,
		id: entry.id,
		vendor: entry.id,
	};
	if (details) {
		declaration.vendorDetails = details;
	}
	return declaration;
};

export const codeScriptKey = (script: Script): string =>
	script.integration ?? script.vendor ?? script.id;
