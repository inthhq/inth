/**
 * Derives declared vendors and per-service vendor choices from a policies
 * session so `AstroConsentClient` methods answer from the live session rather
 * than contract-1 snapshot stubs.
 *
 * @internal
 */
import type {
	ConsentSnapshot,
	ResolvedVendor,
	VendorChoice,
} from '@inth/sdk/engine';
import type { ConsentSession } from '@inth/sdk/session';

const NO_VENDORS: readonly ResolvedVendor[] = Object.freeze([]);

const parseInstantMs = (value: string | undefined): number | null => {
	if (!value) {
		return null;
	}
	const parsed = Date.parse(value);
	return Number.isFinite(parsed) ? parsed : null;
};

/**
 * Derive declared non-IAB vendors from the session's resolved services.
 */
export const resolveSessionDeclaredVendors =
	function resolveSessionDeclaredVendors(
		session: ConsentSession | null,
		snapshot: ConsentSnapshot
	): readonly ResolvedVendor[] {
		const services = session?.view?.services;
		if (!services || services.length === 0) {
			return snapshot.vendors?.declared ?? NO_VENDORS;
		}
		return [...services]
			.sort((left, right) => left.id.localeCompare(right.id))
			.map((service) => {
				const resolved: ResolvedVendor = {
					category: service.purpose,
					id: service.id,
					name: service.vendor.name,
					presentable: Boolean(
						service.vendor.name && service.vendor.privacyPolicyUrl
					),
					source: 'manifest',
				};
				if (service.purpose === 'necessary') {
					resolved.disabled = true;
				}
				if (service.vendor.legalName !== undefined) {
					resolved.legalName = service.vendor.legalName;
				}
				if (service.vendor.privacyPolicyUrl !== undefined) {
					resolved.privacyPolicyUrl = service.vendor.privacyPolicyUrl;
				}
				return resolved;
			});
	};

const isOperationKey = (key: string): boolean => !key.startsWith('purpose:');

/**
 * Derive explicit per-service vendor denials from the session state, or
 * `null` when no per-service decision has been recorded.
 */
export const resolveSessionVendorChoice = function resolveSessionVendorChoice(
	session: ConsentSession | null,
	snapshot: ConsentSnapshot
): Readonly<VendorChoice> | null {
	if (!session?.policy) {
		return snapshot.vendorChoice;
	}
	const { state } = session;
	const opRefusals = state.refusals.filter((entry) =>
		isOperationKey(entry.target)
	);
	const opObjections = state.objections.filter((entry) =>
		isOperationKey(entry.operation)
	);
	const opGrants = state.grants.filter((entry) => isOperationKey(entry.target));
	const opClearedRefusals = state.cleared.refusals.filter((entry) =>
		isOperationKey(entry.target)
	);
	const opClearedObjections = state.cleared.objections.filter((entry) =>
		isOperationKey(entry.operation)
	);
	if (
		opRefusals.length === 0 &&
		opObjections.length === 0 &&
		opGrants.length === 0 &&
		opClearedRefusals.length === 0 &&
		opClearedObjections.length === 0
	) {
		return null;
	}
	const deniedSet = new Set<string>();
	let confirmedAt = 0;
	const noteTime = (iso: string): void => {
		const ms = parseInstantMs(iso);
		if (ms !== null && ms > confirmedAt) {
			confirmedAt = ms;
		}
	};
	for (const entry of opRefusals) {
		deniedSet.add(entry.target);
		noteTime(entry.at);
	}
	for (const entry of opObjections) {
		deniedSet.add(entry.operation);
		noteTime(entry.at);
	}
	for (const entry of opGrants) {
		noteTime(entry.at);
	}
	for (const entry of opClearedRefusals) {
		noteTime(entry.at);
	}
	for (const entry of opClearedObjections) {
		noteTime(entry.at);
	}
	return Object.freeze({
		confirmedAt,
		denied: Object.freeze([...deniedSet].sort()),
		version: 1,
	});
};
