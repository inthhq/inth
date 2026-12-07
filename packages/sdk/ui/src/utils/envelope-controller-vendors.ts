import type {
	ControllerSession,
	SurfaceCodeVendor,
	SurfaceRowView,
} from './envelope-controller-types';
import { controlInitiallyChecked, surfaceRows } from './envelope-surface';
import type {
	SurfaceControl,
	SurfaceEnvelope,
	SurfaceRow,
	SurfaceText,
} from './envelope-surface';

export const CODE_VENDOR_CONTROL_PREFIX = 'code-vendor:';
export const CODE_VENDOR_SWITCH_KIND = 'code-vendor-switch';

export const codeVendorControlId = (
	vendorId: string,
	purpose: string
): string => `${CODE_VENDOR_CONTROL_PREFIX}${vendorId}@${purpose}`;

export const parseCodeVendorControlId = (
	id: string
): { readonly purpose: string; readonly vendorId: string } | null => {
	if (!id.startsWith(CODE_VENDOR_CONTROL_PREFIX)) {
		return null;
	}
	const rest = id.slice(CODE_VENDOR_CONTROL_PREFIX.length);
	const sep = rest.lastIndexOf('@');
	if (sep <= 0 || sep === rest.length - 1) {
		return null;
	}
	return {
		purpose: rest.slice(sep + 1),
		vendorId: rest.slice(0, sep),
	};
};

export const policyOperationIdsOf = (env: SurfaceEnvelope): Set<string> => {
	const ids = new Set<string>();
	for (const control of env.controls) {
		if (
			control.kind === 'operation-switch' ||
			control.kind === 'objection-switch'
		) {
			if (control.operation !== undefined) {
				ids.add(control.operation);
			}
			if (control.vendor) {
				ids.add(control.vendor);
			}
		}
	}
	return ids;
};

export const syntheticCodeVendorControl = (
	vendor: SurfaceCodeVendor,
	purpose: string,
	parentId: string | undefined,
	refused: boolean
): SurfaceControl => ({
	disabled: vendor.disabled === true || purpose === 'necessary',
	group: 'settings',
	id: codeVendorControlId(vendor.id, purpose),
	kind: CODE_VENDOR_SWITCH_KIND,
	layer: 'settings',
	locked: false,
	operation: vendor.id,
	parent: parentId,
	purposes: [purpose],
	required: false,
	value: !refused,
	vendor: vendor.id,
});

export const refusedSetOf = (session: ControllerSession): Set<string> => {
	const refused = session.codeVendors?.refused;
	return refused && refused.length > 0 ? new Set(refused) : new Set<string>();
};

const isPolicyOwnedVendor = (
	session: ControllerSession,
	vendorId: string,
	covered: ReadonlySet<string>
): boolean =>
	covered.has(vendorId) ||
	session.gates?.has(vendorId) === true ||
	session.policy?.operations?.some(
		(op) =>
			op.key === vendorId ||
			op.service === vendorId ||
			op.key.startsWith(`${vendorId}/`)
	) === true ||
	session.view?.services?.some(
		(svc) =>
			svc.id === vendorId ||
			svc.operations.some(
				(op) => op === vendorId || op.startsWith(`${vendorId}/`)
			)
	) === true;

export const eligibleCodeVendors = (
	session: ControllerSession,
	env: SurfaceEnvelope | null
): readonly SurfaceCodeVendor[] => {
	const declared = session.codeVendors?.declared;
	if (!env || !declared || declared.length === 0) {
		return [];
	}
	const covered = policyOperationIdsOf(env);
	return declared.filter(
		(vendor) => !isPolicyOwnedVendor(session, vendor.id, covered)
	);
};

export const checkedPurposesOf = (rows: readonly SurfaceRow[]): Set<string> =>
	new Set(
		rows.flatMap((row) => {
			const purpose =
				row.control.kind === 'purpose-switch'
					? row.control.purposes?.[0]
					: undefined;
			return purpose !== undefined && row.checked ? [purpose] : [];
		})
	);

export const activeCodeVendorDecisions = (
	codeVendorDraft: ReadonlyMap<string, boolean>,
	codeVendorsById: ReadonlyMap<string, SurfaceCodeVendor>,
	checkedPurposes: ReadonlySet<string>,
	refusedSet: ReadonlySet<string>
): Map<string, boolean> => {
	const decisions = new Map<string, boolean>();
	for (const [id, value] of codeVendorDraft) {
		const vendor = codeVendorsById.get(id);
		if (!vendor || vendor.disabled === true) {
			continue;
		}
		if (value === !refusedSet.has(id)) {
			continue;
		}
		if (!vendor.categories.some((purpose) => checkedPurposes.has(purpose))) {
			continue;
		}
		decisions.set(id, value);
	}
	return decisions;
};

export const codeVendorGranted = (
	codeVendorDraft: ReadonlyMap<string, boolean>,
	vendor: SurfaceCodeVendor,
	refusedSet: ReadonlySet<string>
): boolean => {
	if (vendor.disabled === true) {
		return true;
	}
	const staged = codeVendorDraft.get(vendor.id);
	return staged === undefined ? !refusedSet.has(vendor.id) : staged;
};

export const rowsWithCodeVendors = (input: {
	readonly env: SurfaceEnvelope | null;
	readonly draft: ReadonlyMap<string, boolean>;
	readonly codeVendorDraft: ReadonlyMap<string, boolean>;
	readonly codeVendors: readonly SurfaceCodeVendor[];
	readonly refusedSet: ReadonlySet<string>;
}): SurfaceRow[] => {
	const { codeVendorDraft, codeVendors, draft, env, refusedSet } = input;
	const baseRows = env ? surfaceRows(env, draft) : [];
	if (codeVendors.length === 0) {
		return baseRows;
	}
	return baseRows.map((row) => {
		const purpose =
			row.control.kind === 'purpose-switch'
				? row.control.purposes?.[0]
				: undefined;
		if (purpose === undefined) {
			return row;
		}
		const matching = codeVendors.filter((vendor) =>
			vendor.categories.includes(purpose)
		);
		if (matching.length === 0) {
			return row;
		}
		const parentActive =
			row.checked ||
			((draft.get(row.control.id) ?? controlInitiallyChecked(row.control)) &&
				matching.some(
					(vendor) =>
						vendor.disabled !== true &&
						codeVendorGranted(codeVendorDraft, vendor, refusedSet)
				));
		const extra = matching.map((vendor): SurfaceRow => {
			const control = syntheticCodeVendorControl(
				vendor,
				purpose,
				row.control.id,
				refusedSet.has(vendor.id)
			);
			const disabled = control.disabled === true;
			const checked = disabled
				? true
				: parentActive &&
					codeVendorGranted(codeVendorDraft, vendor, refusedSet);
			return {
				checked,
				children: [],
				control,
				disabled,
				needsGuardian: false,
				unanswered: false,
			};
		});
		return {
			...row,
			checked: parentActive,
			children: [...row.children, ...extra],
		};
	});
};

export const codeVendorRowView = (
	text: SurfaceText,
	vendor: SurfaceCodeVendor,
	control: SurfaceControl,
	checked: boolean,
	disabled: boolean
): SurfaceRowView => ({
	checked,
	children: [],
	description: vendor.description,
	descriptionLang: undefined,
	disabled,
	id: control.id,
	kind: control.kind,
	lang: text.language,
	note: vendor.description,
	noteLang: undefined,
	title: vendor.name ?? vendor.id,
});

export const necessaryCodeVendorsOf = (
	rows: readonly SurfaceRow[],
	codeVendors: readonly SurfaceCodeVendor[],
	text: SurfaceText
): readonly {
	readonly control: SurfaceControl;
	readonly rowView: SurfaceRowView;
}[] => {
	const hasNecessaryRow = rows.some(
		(row) =>
			row.control.kind === 'purpose-switch' &&
			row.control.purposes?.[0] === 'necessary'
	);
	if (hasNecessaryRow || codeVendors.length === 0) {
		return [];
	}
	return codeVendors
		.filter((vendor) => vendor.categories.includes('necessary'))
		.map((vendor) => {
			const control = syntheticCodeVendorControl(
				vendor,
				'necessary',
				undefined,
				false
			);
			return {
				control,
				rowView: codeVendorRowView(text, vendor, control, true, true),
			};
		});
};

export const vendorPoliciesOf = (
	session: ControllerSession,
	codeVendors: readonly SurfaceCodeVendor[]
): Record<string, string> => {
	const vendorPolicies: Record<string, string> = {};
	for (const vendor of codeVendors) {
		if (vendor.privacyPolicyUrl) {
			vendorPolicies[vendor.id] = vendor.privacyPolicyUrl;
		}
	}
	for (const service of session.view?.services ?? []) {
		const url = service.vendor.privacyPolicyUrl;
		if (url) {
			for (const operation of service.operations) {
				vendorPolicies[operation] = url;
			}
		}
	}
	return vendorPolicies;
};
