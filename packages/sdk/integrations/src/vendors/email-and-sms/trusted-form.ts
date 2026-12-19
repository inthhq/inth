import type { Script } from '@inth/sdk/engine';

import { resolvedManifestToScript } from '../../engine/runtime';
import { defineRemote } from '../../remote-define';
import {
	getCompiledManifest,
	vendorManifestContract,
} from '../../resolve-manifest';
import type {
	ResolvedManifest,
	VendorManifest,
} from '../../vendor-manifest.model';
import { skipScript } from '../_shared/required-id.model';

const stop = {
	global: 'trustedFormStopRecording',
	type: 'callGlobal',
} as const;

export const trustedFormManifest = {
	...vendorManifestContract,
	category: '{{category}}',
	install: [
		{
			async: true,
			attributes: { referrerpolicy: '{{policy}}' },
			src: 'https://api.trustedform.com/trustedform.js?{{query}}',
			type: 'loadScript',
		},
	],
	onConsentDenied: [stop],
	onLoadDenied: [stop],
	persistAfterConsentRevoked: true,
	target: 'body',
	vendor: 'trusted-form',
	vendorDetails: {
		homepageUrl: 'https://activeprospect.com/trustedform/',
		legalName: 'ActiveProspect, Inc.',
		name: 'TrustedForm Certify',
		privacyPolicyUrl: 'https://activeprospect.com/privacy-policy/',
	},
} satisfies VendorManifest;

export interface TrustedFormOptions {
	/** Literal ID of the target form in this document, without a leading #. */
	formId: string;
	category?: Script['category'];
	field?: string;
	pingField?: string;
	provideReferrer?: boolean;
	sandbox?: boolean;
	invertFieldSensitivity?: boolean;
	useTaggedConsent?: boolean;
}

const certField = 'xxTrustedFormCertUrl';
const pingFieldName = 'xxTrustedFormPingUrl';
const id = /^[a-zA-Z0-9_-]{1,200}$/u;
const fieldName =
	/^(?!__proto__$|constructor$|prototype$)[a-zA-Z0-9_-]{1,200}$/u;

const validFields = function validFields(
	field = certField,
	pingField = pingFieldName
): boolean {
	return (
		typeof field === 'string' &&
		typeof pingField === 'string' &&
		fieldName.test(field) &&
		fieldName.test(pingField) &&
		field !== pingField
	);
};

const resolveTrustedForm = function resolveTrustedForm({
	formId,
	category = 'marketing',
	field = certField,
	pingField = pingFieldName,
	provideReferrer = false,
	sandbox = false,
	invertFieldSensitivity = true,
	useTaggedConsent = false,
}: TrustedFormOptions): ResolvedManifest {
	if (!validFields(field, pingField)) {
		throw new Error(
			'Certificate and ping fields must have distinct, valid names.'
		);
	}
	// Use one input for the certificate and the legacy token.
	const query = new URLSearchParams({
		field,
		form_selector: `#${formId}`,
		invert_field_sensitivity: String(invertFieldSensitivity),
		ping_field: pingField,
		provide_referrer: String(provideReferrer),
		sandbox: String(sandbox),
		token_field: field,
		use_tagged_consent: String(useTaggedConsent),
	});
	return {
		...getCompiledManifest(trustedFormManifest, {
			category,
			policy: provideReferrer
				? 'strict-origin-when-cross-origin'
				: 'no-referrer',
			query: query.toString(),
		}),
		requires: 2,
		waitForFormId: formId,
	};
};

export const remote =
	/* @__PURE__ */
	defineRemote(
		'trustedForm',
		{
			category: {
				default: 'marketing',
				kind: 'enum',
				label: 'Consent category',
				values: [
					'marketing',
					'analytics',
					'functionality',
					'experience',
					'necessary',
				],
			},
			field: {
				example: certField,
				kind: 'id',
				label: 'Certificate field',
				pattern: fieldName.source,
				required: false,
			},
			formId: {
				example: 'contact-form',
				kind: 'id',
				label: 'Form ID',
				pattern: id.source,
				required: true,
			},
			invertFieldSensitivity: {
				default: true,
				kind: 'boolean',
				label: 'Mask form fields by default',
			},
			pingField: {
				example: pingFieldName,
				kind: 'id',
				label: 'Ping field',
				pattern: fieldName.source,
				required: false,
			},
			provideReferrer: {
				default: false,
				kind: 'boolean',
				label: 'Send the referring page',
			},
			sandbox: { default: false, kind: 'boolean', label: 'Sandbox mode' },
			useTaggedConsent: {
				default: false,
				kind: 'boolean',
				label: 'Use consent tags',
			},
		},
		resolveTrustedForm
	);

/** Start Certify after permission and form mount. Recording covers the page.
 * Leave reloadOnConsentRevoked enabled. A stopped session cannot resume. */
export const trustedForm = function trustedForm(
	options: TrustedFormOptions
): Script {
	if (
		!options ||
		typeof options.formId !== 'string' ||
		!id.test(options.formId) ||
		!validFields(options.field, options.pingField)
	) {
		return skipScript('trustedForm: invalid form ID or hidden field name', {
			category: options?.category ?? 'marketing',
			manifest: trustedFormManifest,
		});
	}
	return resolvedManifestToScript(resolveTrustedForm(options));
};

/** Read at submission time. A URL indicates field readiness only. */
export const getTrustedFormCertificate = function getTrustedFormCertificate(
	form: HTMLFormElement,
	field = certField
): string | undefined {
	const input = form.elements.namedItem(field);
	if (
		!(input instanceof HTMLInputElement) ||
		input.type !== 'hidden' ||
		input.name !== field ||
		input.disabled
	) {
		return;
	}
	const url = input.value.trim();
	return /^https:\/\/cert\.trustedform\.com\/[a-zA-Z0-9_-]+$/u.test(url)
		? url
		: undefined;
};

/** Notify once when the hidden field is ready, including if it already exists.
 * Call the returned function on unmount or when abandoning a submission. */
export const onTrustedFormCertificate = function onTrustedFormCertificate(
	form: HTMLFormElement,
	ready: (url: string) => void,
	field = certField
): () => void {
	const check = (observer: MutationObserver) => {
		const url = getTrustedFormCertificate(form, field);
		if (url) {
			observer.disconnect();
			ready(url);
		}
	};
	const observer = new MutationObserver((_, current) => check(current));
	observer.observe(form, {
		attributeFilter: ['name', 'type', 'value', 'disabled'],
		childList: true,
		subtree: true,
	});
	check(observer);
	return () => observer.disconnect();
};
