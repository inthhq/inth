import {
	AUTOMATIC_INTEGRATION_IDS,
	CONSENT_CATEGORY_IDS,
	LOCALE_TAG_PATTERN,
	SK_AD_NETWORK_IDENTIFIER_PATTERN,
} from './constants';
import type { AutomaticIntegrationId, ConsentCategoryId } from './constants';
import { InthPluginError } from './inth-plugin-error';
import { normalizeProjectUrl, ProjectUrlError } from './project-url';
import { resolveAndroidMavenRepository } from './resolve-android-maven-repository';
import type { InthAndroidMavenRepository } from './resolve-android-maven-repository';
import type { InthThemePluginProps } from './with-inth-theme';

/**
 * One locale's Markdown prompt copy, ready to write into a string table.
 *
 * `locale` doubles as the `.lproj` bundle's name, which is why
 * {@link LOCALE_TAG_PATTERN} gates it in `resolveParams`.
 */
export interface InthTrackingMarkdownLocalization {
	/** Locale tag as Xcode spells it, for example `fr-CA`. */
	readonly locale: string;
	/** Markdown prompt copy, trimmed. */
	readonly value: string;
}

/**
 * IAB TCF settings for the embedded cores.
 *
 * Setting these turns IAB TCF on: the core writes `IABTCF_CmpSdkID` and
 * `IABTCF_CmpSdkVersion` at startup and can commit IAB choices. There is no
 * default CMP ID, so `cmpId` must be the ID IAB Europe registered for your CMP.
 */
export interface InthIabPluginProps {
	/** Registered CMP ID, a whole number from 2 to 4095. */
	cmpId: number;
	/** Your CMP version, a whole number from 0 to 4095. */
	cmpVersion: number;
	/** Two-letter country code of the publisher, such as `DE`. */
	publisherCountryCode: string;
	/**
	 * TCF consent screen number, a whole number from 0 to 63.
	 *
	 * @defaultValue 1
	 */
	consentScreen?: number;
}

/** MSPA mode for covered GPP transactions. */
export type InthGppMspaMode = 'opt-out-option' | 'service-provider';

/**
 * IAB GPP options: the ones web Inth's `gpp` option takes that apply on a
 * device. `true` turns GPP on with the defaults.
 */
export interface InthGppPluginProps {
	/**
	 * MSPA mode. Set it only if you signed the IAB Multi-State Privacy
	 * Agreement; the transaction is then reported as covered.
	 */
	mspaMode?: InthGppMspaMode;
	/**
	 * Categories whose refusal reports an opt-out of sale, sharing and
	 * targeted advertising. `[]` means no category drives them, so they read
	 * "did not opt out", as on web and in the Swift and Kotlin APIs.
	 * `necessary` is always granted, so it never drives them.
	 *
	 * @defaultValue ['marketing']
	 */
	optOutCategories?: readonly ConsentCategoryId[];
	/**
	 * Include the TCF EU section under an `iab` policy.
	 *
	 * @defaultValue true
	 */
	tcf?: boolean;
}

/** Validated GPP options. */
export interface ResolvedInthGppParams {
	/** `null` reports the transaction as not covered and writes no key. */
	readonly mspaMode: InthGppMspaMode | null;
	/**
	 * `null` when the option was not set: no key is written and the cores use
	 * their default, `marketing`. A list, empty included, is written as given.
	 */
	readonly optOutCategories: readonly ConsentCategoryId[] | null;
	readonly tcf: boolean;
}

/** Validated IAB settings. */
export interface ResolvedInthIabParams {
	readonly cmpId: number;
	readonly cmpVersion: number;
	/** Uppercase two-letter code. */
	readonly publisherCountryCode: string;
	/** `null` keeps the core's default of 1 and writes no key. */
	readonly consentScreen: number | null;
}

/**
 * Parameters accepted by `@inth/react-native/expo-plugin` in `app.json`.
 *
 * Everything here is published inside the app binary, so nothing here may be a
 * secret. There is no credential parameter: the embedded cores identify a
 * project by backend URL and send no key, so nothing here has anywhere to put
 * one. See `packages/native-protocol/CONTRACT.md`.
 */
export interface InthPluginProps {
	/** Explicit binary repository. Omit only when the host configures Maven itself. There is no default repository. */
	androidMavenRepository?: InthAndroidMavenRepository;
	/**
	 * The project URL from your Inth dashboard, such as
	 * `https://your-project.inth.app`. Required.
	 *
	 * The mobile SDKs work only with Inth, so the host must be a project host
	 * under `inth.app`, with no port or path. `dryRun` relaxes
	 * that.
	 */
	projectUrl: string;
	/**
	 * Development and CI switch: consent works as normal on the device, and
	 * consent records are dropped instead of sent.
	 *
	 * It also relaxes the `projectUrl` rule to any `https` URL, or `http` on
	 * `localhost`, `127.0.0.1` or `[::1]`. A release build refuses to start
	 * Inth with `dryRun` on, so remove it before you ship.
	 *
	 * @defaultValue false
	 */
	dryRun?: boolean;
	/**
	 * Lets a release build start against an unclaimed temporary sandbox project
	 * (`sandbox-…-inth-sandbox`, made by `npx inth init` without an account),
	 * for a preview build. Without it, a release build against one refuses to
	 * start Inth, as the web SDK's production build fails without
	 * `INTH_ALLOW_UNCLAIMED=1`. A debug build always starts. Claim the project
	 * and drop this before you ship.
	 *
	 * @defaultValue false
	 */
	allowUnclaimedSandbox?: boolean;
	/**
	 * The `property` each consent record names. Defaults to the iOS bundle
	 * identifier and the Android application ID. Sent lowercase.
	 */
	property?: string;
	/**
	 * The consent categories this app offers, the mobile spelling of the
	 * `consentCategories` a web host passes to its provider.
	 *
	 * The declaration only narrows the optional half of the resolved policy
	 * scope: a surface lists `necessary` plus the scope the policy governs that
	 * this list also names, so the same backend and the same declaration render
	 * the same rows on web and mobile. Omit it to declare none: a strict policy
	 * then offers its full scope and a permissive one offers `necessary` alone.
	 */
	consentCategories?: readonly ConsentCategoryId[];
	/**
	 * The IAB vendor ids this app may disclose, the mobile spelling of the
	 * `iab.vendors` array a web host passes to its provider.
	 *
	 * The declaration narrows the vendor drawer only: the vendor list this app
	 * is served keeps the purposes, features, stacks, and both version numbers
	 * the policy was graded against, so a scoped app can still explain what
	 * purpose 7 means. Omit it to disclose every vendor the backend serves.
	 */
	vendors?: readonly number[];
	/**
	 * IAB TCF CMP identity and publisher settings.
	 *
	 * Omit it to leave IAB TCF off. `vendors` only narrows disclosures and does
	 * not turn IAB on.
	 */
	iab?: InthIabPluginProps;
	/**
	 * IAB GPP: the GPP string on the snapshot (`useGPPString()`) and the
	 * `IABGPP_*` keys ad SDKs read. US visitors under a rule that offers an
	 * opt-out get the US National section; an `iab` rule gets the TCF EU
	 * section. Omit it to leave GPP off.
	 */
	gpp?: boolean | InthGppPluginProps;
	/**
	 * Vendor SDKs Inth connects to consent with no app code: `firebaseAnalytics`,
	 * `appsFlyer`, `adjust`, `branch`, `singular` and `posthog`.
	 *
	 * Written as the `com.inth.INTEGRATIONS` meta-data on Android and the
	 * `com.inth.integrations` array in `Info.plist`. At launch the native SDK
	 * looks each vendor SDK up in the app and drives it with the same helper the
	 * manual integration uses; a vendor SDK that is not installed logs a warning
	 * and is skipped. Install and set up each vendor SDK as its own guide says.
	 * Omit it, or pass `[]`, to connect none.
	 */
	integrations?: readonly AutomaticIntegrationId[];
	/**
	 * Write the App Tracking Transparency usage description and SKAdNetwork
	 * items.
	 *
	 * Opt-in and never implied: consent to marketing cookies is not Apple
	 * tracking authorization, and a binary that asks for ATT without needing it
	 * is an App Review problem.
	 *
	 * @defaultValue false
	 */
	enableAppTrackingTransparency?: boolean;
	/**
	 * Value for `NSUserTrackingUsageDescription`, the prompt the user sees.
	 *
	 * Required when ATT is enabled. Apple rejects a generic string, so the
	 * plugin will not invent one.
	 */
	trackingUsageDescription?: string;
	/**
	 * Value for `NSUserTrackingMarkdownUsageDescription`, the expanded European
	 * Union prompt Apple shows in place of the plain one.
	 *
	 * Apple renders it as Markdown: bold, italics, bullet lists, and paragraph
	 * breaks, but no underline. It is optional, and Apple's own region gate picks
	 * who sees it: iOS and iPadOS 27.2 or later, with the device and the signed-in
	 * Apple Account both inside one of the countries Apple enabled it for.
	 * Everywhere else, and on every older system, Apple shows
	 * {@link trackingUsageDescription} instead, which is why the plain key stays
	 * written whenever the App Tracking Transparency opt-in is on. This parameter
	 * never replaces it.
	 *
	 * The copy belongs to a sheet Apple draws: it is compiled into the app binary,
	 * no Inth surface reads it back, and Inth cannot decide when it appears. What
	 * Inth does control is the in-app preference centre, whose copy and styling are
	 * plain text and stay the host's to write.
	 *
	 * A blank value is refused rather than written. Apple answers an empty
	 * `NSUserTrackingMarkdownUsageDescription` with the plain description, so a
	 * blank one builds a binary whose author meant to localize the prompt and did
	 * not.
	 */
	trackingMarkdownUsageDescription?: string;
	/**
	 * Per-locale values for {@link trackingMarkdownUsageDescription}.
	 *
	 * iOS localizes a prompt string through `InfoPlist.strings` inside each
	 * `<locale>.lproj` bundle, because `Info.plist` holds one value per key, so
	 * these go into the bundle rather than into the plist per locale. Each key is a
	 * locale tag as Xcode spells it (`de`, `fr-CA`, `zh-Hans`), and each value is
	 * Markdown in the same grammar as the base string.
	 *
	 * A bundle that already declares the key keeps the host's entry, and every
	 * other entry in the same file is left alone. The base value stays optional:
	 * a locale not named here gets the app's own localization of the key, and with
	 * no base value that is {@link trackingUsageDescription}.
	 */
	trackingMarkdownUsageDescriptionLocalizations?: Readonly<
		Record<string, string>
	>;
	/**
	 * SKAdNetwork identifiers to register, written only when ATT is enabled.
	 *
	 * Each must look like `cstr6suwn9.skadnetwork`.
	 */
	skAdNetworkIdentifiers?: readonly string[];
	/**
	 * Domains to declare in `NSPrivacyTrackingDomains`.
	 *
	 * Defaults to the backend host when ATT is enabled. Accepted only with ATT
	 * enabled, because a tracking domain without a tracking prompt is a
	 * declaration the plugin cannot justify on the host's behalf.
	 */
	privacyTrackingDomains?: readonly string[];
	/**
	 * Force the Global Privacy Control signal on for a staged build.
	 *
	 * @defaultValue false
	 */
	forceGPC?: boolean;
	/**
	 * Let the embedded core start itself at launch.
	 *
	 * Set `false` when the native app installs Inth itself before React Native
	 * starts.
	 *
	 * @defaultValue true
	 */
	autoBootstrap?: boolean;
	/**
	 * Skip the check that the project is building a custom native client.
	 *
	 * For a build harness that drives `expo start` in a container without ever
	 * opening Expo Go.
	 *
	 * @defaultValue false
	 */
	skipNativeBuildCheck?: boolean;
	/**
	 * Appearance of the native consent screens, written into the native theme
	 * keys at prebuild. Field names follow the web `Theme` from `@inth/sdk/ui`.
	 * Omit it to leave those keys to the app.
	 */
	theme?: InthThemePluginProps;
	/**
	 * `false` builds without the stock native consent screens, for an app that
	 * renders its own consent UI with the headless hooks. The iOS pod drops the
	 * SwiftUI screens and the Android build drops `inth-consent-ui`;
	 * `presentConsentPrompt` and `presentPreferences` reject with
	 * `INTH_NATIVE_UI_EXCLUDED`. Cannot be combined with `theme`.
	 *
	 * @defaultValue true
	 */
	nativeUI?: boolean;
}

/** Validated parameters, with defaults applied. */
export interface ResolvedInthParams {
	/** Validated build-only repository. Never copied into extra.inth or native runtime configuration. */
	readonly androidMavenRepository: InthAndroidMavenRepository | null;
	/** The project URL in its normal form, without a trailing slash. */
	readonly projectUrl: string;
	/** Hostname of {@link projectUrl}, used for the iOS privacy manifest. */
	readonly backendHost: string;
	/** Whether consent records are dropped instead of sent. */
	readonly dryRun: boolean;
	/** Whether a release build may start against an unclaimed sandbox project. */
	readonly allowUnclaimedSandbox: boolean;
	/** `property` for consent records, or `null` to let the core derive it. */
	readonly property: string | null;
	/**
	 * Category ids the app declares, de-duplicated; empty means no declaration.
	 *
	 * Written as the `com.inth.categories` plist array and the comma-separated
	 * `com.inth.CATEGORIES` meta-data. Absent keys are the no-declaration answer,
	 * so the empty list is written nowhere rather than as an empty value.
	 */
	readonly consentCategories: readonly ConsentCategoryId[];
	/**
	 * Vendor ids the app declares, de-duplicated; empty means no declaration.
	 *
	 * Written as the `com.inth.vendors` plist string and the comma-separated
	 * `com.inth.VENDORS` meta-data. Absent keys are the full-disclosure answer,
	 * so the empty list is written nowhere rather than as an empty value. Both
	 * embedded cores also prune whatever they are served down to this list, so a
	 * backend that ignores the declaration still cannot widen the drawer.
	 */
	readonly vendors: readonly number[];
	/** IAB settings, or `null` when IAB TCF stays off. */
	readonly iab: ResolvedInthIabParams | null;
	/**
	 * Automatic integration ids, de-duplicated in the order given; empty means
	 * none, and then neither native key is written.
	 */
	readonly integrations: readonly AutomaticIntegrationId[];
	/** GPP options, or `null` when GPP stays off. */
	readonly gpp: ResolvedInthGppParams | null;
	/** App Tracking Transparency opt-in, resolved. */
	readonly appTrackingTransparency: {
		readonly enabled: boolean;
		/**
		 * Base `NSUserTrackingMarkdownUsageDescription`, or `null` to let Apple fall
		 * back to {@link usageDescription}.
		 */
		readonly markdownUsageDescription: string | null;
		/**
		 * Per-locale Markdown prompt copy, in the order the host wrote it.
		 *
		 * Written into each `<locale>.lproj/InfoPlist.strings`, never into the plist.
		 */
		readonly markdownUsageDescriptionLocalizations: readonly InthTrackingMarkdownLocalization[];
		readonly usageDescription: string | null;
		readonly skAdNetworkIdentifiers: readonly string[];
	};
	/** Domains for `NSPrivacyTrackingDomains`; empty unless ATT is enabled. */
	readonly privacyTrackingDomains: readonly string[];
	/** Whether GPC is forced on for this build. */
	readonly forceGPC: boolean;
	/** Whether the embedded core starts itself at launch. */
	readonly autoBootstrap: boolean;
	/** Whether the custom-native-build check is waived. */
	readonly skipNativeBuildCheck: boolean;
}

const USAGE =
	'configure it in app.json as ' +
	`{ "plugins": [["@inth/react-native", { "projectUrl": "https://your-project.inth.app" }]] }`;

/**
 * Options this plugin used to take, with what replaces each one.
 *
 * Props come from `app.json`, so the keys are checked at prebuild even though
 * the type no longer has them.
 */
const RETIRED_MODES: Readonly<Record<string, string>> = {
	custom:
		"mode 'custom' was removed. Set autoBootstrap to false: the native app " +
		'installs Inth itself before React Native starts. Custom transports ' +
		'are gone.',
	hosted:
		"mode 'hosted' was removed. Hosted is the only mode: remove mode and " +
		'keep projectUrl.',
	offline:
		"mode 'offline' was removed. Use dryRun: true for development and CI. " +
		'In production keep projectUrl: policy comes from your Inth project.',
	selfHosted:
		"mode 'selfHosted' was removed and has no replacement. The mobile SDKs " +
		'work only with Inth: remove mode and set projectUrl to your Inth ' +
		'project URL.',
};

/**
 * Policy sources the plugin used to embed. The iOS and Android cores refuse the
 * keys they wrote and stay inactive, because policy now comes only from the
 * Inth project, so prebuild stops here instead of shipping a build that never
 * starts.
 */
const RETIRED_POLICY_OPTIONS = [
	'policy',
	'policyResource',
	'bundleManifest',
] as const;

const assertNoRetiredOptions = function assertNoRetiredOptions(
	props: InthPluginProps
): void {
	const given = props as {
		domain?: unknown;
		initURL?: unknown;
		mode?: unknown;
	} & Partial<Record<(typeof RETIRED_POLICY_OPTIONS)[number], unknown>>;
	const retiredPolicy = RETIRED_POLICY_OPTIONS.filter(
		(key) => given[key] !== undefined
	);
	if (retiredPolicy.length > 0) {
		throw new InthPluginError(
			`${retiredPolicy.join(', ')} ${retiredPolicy.length > 1 ? 'were' : 'was'} ` +
				'removed. Inth on iOS and Android reads policy only from your Inth ' +
				'project and does not start when a build embeds one. Remove ' +
				`${retiredPolicy.join(' and ')}, then run expo prebuild --clean. ` +
				'Policy is fetched from projectUrl.'
		);
	}
	if (given.mode !== undefined) {
		throw new InthPluginError(
			(Object.hasOwn(RETIRED_MODES, String(given.mode))
				? RETIRED_MODES[String(given.mode)]
				: undefined) ??
				`mode was removed; got ${JSON.stringify(given.mode)}. Hosted is ` +
					'the only mode: remove mode and set projectUrl to your Inth ' +
					'project URL.'
		);
	}
	if (given.initURL !== undefined) {
		throw new InthPluginError(
			'initURL was removed and has no replacement. Policy is fetched from ' +
				'projectUrl: remove initURL.'
		);
	}
	if (given.domain !== undefined) {
		throw new InthPluginError(
			'domain was renamed to property. Rename the option: consent records ' +
				'name the property you set.'
		);
	}
};

/** The project URL in its normal form, or the plugin's error for a refused one. */
const resolveProjectUrl = function resolveProjectUrl(
	value: unknown,
	dryRun: boolean
): string {
	if (typeof value !== 'string') {
		throw new InthPluginError(`projectUrl is required. ${USAGE}`);
	}
	try {
		return normalizeProjectUrl(value, { relaxed: dryRun });
	} catch (error) {
		if (error instanceof ProjectUrlError) {
			throw new InthPluginError(error.message, error.reason);
		}
		throw error;
	}
};

/** `www.example.com` from the normal form, without a port. */
const hostOf = function hostOf(projectUrl: string): string {
	return new URL(projectUrl).hostname;
};

const normalizeOptionalText = function normalizeOptionalText(
	value: string | undefined,
	label: string
): string | null {
	if (value === undefined) {
		return null;
	}
	const trimmed = value.trim();
	if (trimmed === '' || /\s/u.test(trimmed)) {
		throw new InthPluginError(`${label} must be a single non-empty token.`);
	}
	return trimmed;
};

const normalizeTrackingDomain = function normalizeTrackingDomain(
	value: string
): string {
	const trimmed = value.trim();
	if (
		trimmed === '' ||
		/\s/u.test(trimmed) ||
		trimmed.includes('://') ||
		trimmed.includes('/') ||
		trimmed.includes(':')
	) {
		throw new InthPluginError(
			`privacyTrackingDomains entries must be bare hostnames such as ` +
				`"ads.example.com"; got ${JSON.stringify(value)}.`
		);
	}
	return trimmed.toLowerCase();
};

const normalizeConsentCategories = function normalizeConsentCategories(
	categories: readonly string[] | undefined
): ConsentCategoryId[] {
	if (categories === undefined) {
		return [];
	}
	if (categories.length === 0) {
		// An empty list means "no declaration" to both cores, which is the
		// policy's answer for an app that declares nothing, not an app that
		// offers nothing. Omitting the parameter says that honestly.
		throw new InthPluginError(
			'consentCategories must name at least one category. Omit it ' +
				'entirely when the app declares no categories.'
		);
	}
	const trimmed = categories.map((category) => category.trim());
	const unknown = [
		...new Set(
			trimmed.filter(
				(category) =>
					!(CONSENT_CATEGORY_IDS as readonly string[]).includes(category)
			)
		),
	];
	if (unknown.length > 0) {
		// Both cores drop an unknown name rather than trusting it, so writing it
		// would ship a declaration whose rows quietly differ from the list the
		// host typed. Refuse it while someone is still reading app.json.
		throw new InthPluginError(
			`consentCategories accepts only ` +
				`${CONSENT_CATEGORY_IDS.join(', ')}; unknown: ` +
				`${unknown.map((name) => JSON.stringify(name)).join(', ')}.`
		);
	}
	return [...new Set(trimmed)] as ConsentCategoryId[];
};

/**
 * Validate and de-duplicate a declared vendor scope.
 *
 * Ids are positive integers because that is what the IAB publishes and what both
 * cores parse; an entry that is not one is dropped by the readers rather than
 * trusted, so the plugin refuses it here instead of shipping a declaration whose
 * drawer quietly differs from the list someone typed into `app.json`.
 *
 * An id the served vendor list does not carry costs nothing: pruning a document
 * never adds an entry to satisfy a scope, so a custom or out-of-range id is
 * simply an id nobody is ever shown.
 */
const normalizeVendors = function normalizeVendors(
	vendors: readonly number[] | undefined
): number[] {
	if (vendors === undefined) {
		return [];
	}
	if (vendors.length === 0) {
		// An empty list means "no declaration" to both cores, which is every
		// vendor the backend serves: the opposite of what a host typing `[]`
		// looks like it means. Omitting the parameter says that honestly.
		throw new InthPluginError(
			'vendors must name at least one vendor id. Omit it entirely to ' +
				'disclose every vendor the backend serves.'
		);
	}
	const invalid = [
		...new Set(
			vendors.filter(
				(vendor) =>
					!Number.isInteger(vendor) || !Number.isFinite(vendor) || vendor <= 0
			)
		),
	];
	if (invalid.length > 0) {
		throw new InthPluginError(
			`vendors accepts positive integer IAB vendor ids; invalid: ` +
				`${invalid.map((vendor) => JSON.stringify(vendor)).join(', ')}.`
		);
	}
	return [...new Set(vendors)];
};

/**
 * Validate the automatic integration ids.
 *
 * Both native SDKs ignore an id they do not know, so an unknown one is refused
 * here, while someone is still reading `app.json`, rather than shipping a build
 * that quietly connects less than the list says.
 */
const normalizeIntegrations = function normalizeIntegrations(
	integrations: readonly string[] | undefined
): AutomaticIntegrationId[] {
	if (integrations === undefined) {
		return [];
	}
	if (!Array.isArray(integrations)) {
		throw new InthPluginError(
			`integrations must be an array of ids such as ["firebaseAnalytics", "appsFlyer"].`
		);
	}
	const unknown = [
		...new Set(
			integrations.filter(
				(id) =>
					typeof id !== 'string' ||
					!(AUTOMATIC_INTEGRATION_IDS as readonly string[]).includes(id)
			)
		),
	];
	if (unknown.length > 0) {
		throw new InthPluginError(
			`integrations accepts only ${AUTOMATIC_INTEGRATION_IDS.join(', ')}; ` +
				`unknown: ${unknown.map((id) => JSON.stringify(id)).join(', ')}.`
		);
	}
	return [...new Set(integrations)] as AutomaticIntegrationId[];
};

const isWholeNumberIn = function isWholeNumberIn(
	value: unknown,
	min: number,
	max: number
): value is number {
	return (
		typeof value === 'number' &&
		Number.isInteger(value) &&
		value >= min &&
		value <= max
	);
};

/**
 * Validate the IAB settings.
 *
 * The ranges are the ones both cores enforce before they write a CMP ID or
 * encode a TC String. Refusing here keeps a wrong CMP ID out of the binary.
 */
const normalizeIab = function normalizeIab(
	iab: InthIabPluginProps | undefined
): ResolvedInthIabParams | null {
	if (iab === undefined) {
		return null;
	}
	if (iab === null || typeof iab !== 'object') {
		throw new InthPluginError(
			'iab must be an object such as { "cmpId": 123, "cmpVersion": 1, ' +
				'"publisherCountryCode": "DE" }. Omit it to leave IAB TCF off.'
		);
	}
	if (!isWholeNumberIn(iab.cmpId, 2, 4095)) {
		throw new InthPluginError(
			`iab.cmpId must be the CMP ID IAB Europe registered for your CMP, a ` +
				`whole number from 2 to 4095. There is no default. Got ` +
				`${JSON.stringify(iab.cmpId)}.`
		);
	}
	if (!isWholeNumberIn(iab.cmpVersion, 0, 4095)) {
		throw new InthPluginError(
			`iab.cmpVersion must be a whole number from 0 to 4095. Got ` +
				`${JSON.stringify(iab.cmpVersion)}.`
		);
	}
	const country =
		typeof iab.publisherCountryCode === 'string'
			? iab.publisherCountryCode.trim().toUpperCase()
			: '';
	if (!/^[A-Z]{2}$/u.test(country)) {
		throw new InthPluginError(
			`iab.publisherCountryCode must be a two-letter country code such as ` +
				`"DE". Got ${JSON.stringify(iab.publisherCountryCode)}.`
		);
	}
	if (
		iab.consentScreen !== undefined &&
		!isWholeNumberIn(iab.consentScreen, 0, 63)
	) {
		throw new InthPluginError(
			`iab.consentScreen must be a whole number from 0 to 63. Got ` +
				`${JSON.stringify(iab.consentScreen)}.`
		);
	}
	return {
		cmpId: iab.cmpId,
		cmpVersion: iab.cmpVersion,
		consentScreen: iab.consentScreen ?? null,
		publisherCountryCode: country,
	};
};

/**
 * Validate `gpp.optOutCategories`, keeping an empty list empty.
 *
 * Unlike `consentCategories`, an empty list is a real answer here: no
 * category drives the opt-outs. Collapsing it into "not set" would make
 * both cores report an opt-out whenever `marketing` is refused, a signal the
 * app did not configure. `necessary` is dropped, since it is always granted.
 */
const normalizeGppOptOutCategories = function normalizeGppOptOutCategories(
	categories: readonly string[]
): ConsentCategoryId[] {
	if (!Array.isArray(categories)) {
		throw new InthPluginError(
			'gpp.optOutCategories must be an array of category ids, such as ' +
				'["marketing"]. Use [] for no category-driven opt-out.'
		);
	}
	const trimmed = categories.map((category) => String(category).trim());
	const unknown = [
		...new Set(
			trimmed.filter(
				(category) =>
					!(CONSENT_CATEGORY_IDS as readonly string[]).includes(category)
			)
		),
	];
	if (unknown.length > 0) {
		throw new InthPluginError(
			`gpp.optOutCategories accepts only ${CONSENT_CATEGORY_IDS.join(', ')}; ` +
				`unknown: ${unknown.map((name) => JSON.stringify(name)).join(', ')}.`
		);
	}
	return [...new Set(trimmed)].filter(
		(category) => category !== 'necessary'
	) as ConsentCategoryId[];
};

const GPP_MSPA_MODES: readonly InthGppMspaMode[] = [
	'opt-out-option',
	'service-provider',
];

/**
 * Validate the GPP options.
 *
 * An unknown MSPA mode is refused rather than dropped: a covered-transaction
 * claim is the publisher's to make, and a typo would ship a binary that
 * reports a transaction as not covered while `app.json` says otherwise.
 */
const normalizeGpp = function normalizeGpp(
	gpp: boolean | InthGppPluginProps | undefined
): ResolvedInthGppParams | null {
	if (gpp === undefined || gpp === false) {
		return null;
	}
	if (gpp === true) {
		return { mspaMode: null, optOutCategories: null, tcf: true };
	}
	if (gpp === null || typeof gpp !== 'object') {
		throw new InthPluginError(
			'gpp must be true or an object such as { "mspaMode": "opt-out-option" }. ' +
				'Omit it to leave GPP off.'
		);
	}
	if (gpp.mspaMode !== undefined && !GPP_MSPA_MODES.includes(gpp.mspaMode)) {
		throw new InthPluginError(
			`gpp.mspaMode must be ${GPP_MSPA_MODES.map((mode) => JSON.stringify(mode)).join(' or ')}. ` +
				`Got ${JSON.stringify(gpp.mspaMode)}. Omit it unless you signed the MSPA.`
		);
	}
	if (gpp.tcf !== undefined && typeof gpp.tcf !== 'boolean') {
		throw new InthPluginError(
			`gpp.tcf must be true or false. Got ${JSON.stringify(gpp.tcf)}.`
		);
	}
	return {
		mspaMode: gpp.mspaMode ?? null,
		optOutCategories:
			gpp.optOutCategories === undefined
				? null
				: normalizeGppOptOutCategories(gpp.optOutCategories),
		tcf: gpp.tcf ?? true,
	};
};

/**
 * Trim a Markdown prompt value, refusing one that carries no copy.
 *
 * Blank is not a default here. Apple answers an empty
 * `NSUserTrackingMarkdownUsageDescription` with the plain description, so a value
 * that trims to nothing builds a binary whose author meant to change the expanded
 * prompt and changed nothing.
 */
const normalizeMarkdownUsageDescription =
	function normalizeMarkdownUsageDescription(
		value: string | undefined,
		label: string
	): string {
		const trimmed = typeof value === 'string' ? value.trim() : '';
		if (trimmed === '') {
			throw new InthPluginError(
				`${label} is blank. Apple shows ` +
					`NSUserTrackingUsageDescription whenever the Markdown key carries ` +
					`no copy, so an empty one ships a binary that looks like it has an ` +
					`expanded prompt and does not. Write the Markdown prompt, or omit ` +
					`${label} to ship the plain one alone.`
			);
		}
		return trimmed;
	};

/**
 * Validate the per-locale Markdown prompt map.
 *
 * A locale tag is not only a label: it names the `<locale>.lproj` bundle the
 * string is written into, so a tag with a path separator in it would put a file
 * somewhere no build ever reads. That check is here for the same reason the
 * SKAdNetwork shape check is, to catch a paste error at prebuild rather than ship
 * a localization that silently does nothing.
 *
 * An empty value is refused for the reason the base string is, and de-duplication
 * runs on the trimmed tag so two spellings of one locale cannot both reach a
 * bundle.
 */
const normalizeMarkdownLocalizations = function normalizeMarkdownLocalizations(
	localizations: Readonly<Record<string, string>> | undefined
): InthTrackingMarkdownLocalization[] {
	if (localizations === undefined) {
		return [];
	}

	const entries = Object.entries(localizations);
	if (entries.length === 0) {
		throw new InthPluginError(
			'trackingMarkdownUsageDescriptionLocalizations is empty. Omit it ' +
				'entirely to ship the base prompt in the app default language.'
		);
	}

	const invalidLocales = [
		...new Set(
			entries
				.map(([locale]) => locale.trim())
				.filter((locale) => !LOCALE_TAG_PATTERN.test(locale))
		),
	];
	if (invalidLocales.length > 0) {
		throw new InthPluginError(
			`trackingMarkdownUsageDescriptionLocalizations keys must be locale ` +
				`tags Xcode writes a bundle for, such as "de", "fr-CA", or ` +
				`"zh-Hans", because each one names the .lproj folder the string is ` +
				`written into; invalid: ` +
				`${invalidLocales.map((locale) => JSON.stringify(locale)).join(', ')}.`
		);
	}

	const blankLocales = [
		...new Set(
			entries
				.filter(([, value]) => typeof value !== 'string' || value.trim() === '')
				.map(([locale]) => locale.trim())
		),
	];
	if (blankLocales.length > 0) {
		throw new InthPluginError(
			`trackingMarkdownUsageDescriptionLocalizations has no copy for ` +
				`${blankLocales.join(', ')}. An empty value is not a localization, ` +
				`and Apple answers one with the plain description, which is the ` +
				`copy these locales were meant to replace. Fill them in, or drop ` +
				`those keys.`
		);
	}

	const byLocale = new Map<string, string>();
	for (const [locale, value] of entries) {
		const trimmed = typeof value === 'string' ? value.trim() : '';
		if (trimmed !== '') {
			byLocale.set(locale.trim(), trimmed);
		}
	}

	return [...byLocale].map(([locale, value]) => ({ locale, value }));
};

const resolveAppTrackingTransparency = function resolveAppTrackingTransparency(
	props: InthPluginProps
): ResolvedInthParams['appTrackingTransparency'] {
	const enabled = props.enableAppTrackingTransparency ?? false;

	// Asked before anything is validated, because "opt-in off, but here is
	// Markdown copy" has no good write to fall back to: the string would be
	// compiled into the binary and no sheet would ever draw it.
	const markdownProps = [
		props.trackingMarkdownUsageDescription === undefined
			? null
			: 'trackingMarkdownUsageDescription',
		props.trackingMarkdownUsageDescriptionLocalizations === undefined
			? null
			: 'trackingMarkdownUsageDescriptionLocalizations',
	].filter((name): name is string => name !== null);

	if (!enabled && markdownProps.length > 0) {
		throw new InthPluginError(
			`enableAppTrackingTransparency is off, which leaves ` +
				`${markdownProps.join(' and ')} describing a prompt that cannot ` +
				`appear: only the expanded European Union ATT prompt reads ` +
				`NSUserTrackingMarkdownUsageDescription. Turn on App Tracking ` +
				`Transparency, or remove the Markdown description.`
		);
	}

	const markdownUsageDescription =
		props.trackingMarkdownUsageDescription === undefined
			? null
			: normalizeMarkdownUsageDescription(
					props.trackingMarkdownUsageDescription,
					'trackingMarkdownUsageDescription'
				);
	const markdownUsageDescriptionLocalizations = normalizeMarkdownLocalizations(
		props.trackingMarkdownUsageDescriptionLocalizations
	);

	if (!enabled) {
		return {
			enabled: false,
			markdownUsageDescription: null,
			markdownUsageDescriptionLocalizations: [],
			skAdNetworkIdentifiers: [],
			usageDescription: null,
		};
	}

	const usageDescription = props.trackingUsageDescription?.trim();
	if (!usageDescription) {
		throw new InthPluginError(
			'enableAppTrackingTransparency needs trackingUsageDescription: the ' +
				'string the permission prompt shows. App Review rejects a generic ' +
				'one, so this plugin will not write a placeholder.'
		);
	}

	const identifiers = props.skAdNetworkIdentifiers ?? [];
	const invalid = identifiers.filter(
		(identifier) => !SK_AD_NETWORK_IDENTIFIER_PATTERN.test(identifier.trim())
	);
	if (invalid.length > 0) {
		throw new InthPluginError(
			`skAdNetworkIdentifiers must look like "cstr6suwn9.skadnetwork"; ` +
				`invalid: ${invalid.map((value) => JSON.stringify(value)).join(', ')}.`
		);
	}

	return {
		enabled: true,
		markdownUsageDescription,
		markdownUsageDescriptionLocalizations,
		skAdNetworkIdentifiers: [
			...new Set(identifiers.map((identifier) => identifier.trim())),
		],
		usageDescription,
	};
};

/**
 * Resolve, validate, and default the plugin props.
 *
 * @param props - The value the host put in `app.json` for this plugin.
 * @returns Values ready to write into the native projects.
 * @throws {InthPluginError} When a value cannot be embedded safely.
 */
export const resolveParams = function resolveParams(
	props: InthPluginProps | undefined
): ResolvedInthParams {
	if (props === undefined || props === null) {
		throw new InthPluginError(`no parameters were passed; ${USAGE}`);
	}

	assertNoRetiredOptions(props);
	if (props.dryRun !== undefined && typeof props.dryRun !== 'boolean') {
		throw new InthPluginError(
			`dryRun must be true or false. Got ${JSON.stringify(props.dryRun)}.`
		);
	}
	const dryRun = props.dryRun === true;
	if (
		props.allowUnclaimedSandbox !== undefined &&
		typeof props.allowUnclaimedSandbox !== 'boolean'
	) {
		throw new InthPluginError(
			`allowUnclaimedSandbox must be true or false. Got ${JSON.stringify(props.allowUnclaimedSandbox)}.`
		);
	}
	const projectUrl = resolveProjectUrl(props.projectUrl, dryRun);
	const backendHost = hostOf(projectUrl);

	const att = resolveAppTrackingTransparency(props);

	let privacyTrackingDomains: string[] = [];
	if (props.privacyTrackingDomains !== undefined) {
		if (!att.enabled) {
			throw new InthPluginError(
				'privacyTrackingDomains was set without ' +
					'enableAppTrackingTransparency. Declaring a tracking domain ' +
					'without a tracking prompt is a claim this plugin will not make ' +
					'for you: enable ATT here, or declare the domains yourself under ' +
					'ios.privacyManifests in app.json.'
			);
		}
		privacyTrackingDomains = [
			...new Set(props.privacyTrackingDomains.map(normalizeTrackingDomain)),
		];
	} else if (att.enabled) {
		privacyTrackingDomains = [backendHost];
	}

	if (att.enabled) {
		if (!privacyTrackingDomains.includes(backendHost)) {
			throw new InthPluginError(
				`privacyTrackingDomains must list ${backendHost}, the host of ` +
					`projectUrl. Consent records and the Inth subject id are sent ` +
					`there, so Apple expects it declared whenever the app tracks. ` +
					`Got ${privacyTrackingDomains.join(', ') || '(none)'}.`
			);
		}
	}

	return {
		allowUnclaimedSandbox: props.allowUnclaimedSandbox === true,
		androidMavenRepository: resolveAndroidMavenRepository(
			props.androidMavenRepository
		),
		appTrackingTransparency: att,
		autoBootstrap: props.autoBootstrap ?? true,
		backendHost,
		consentCategories: normalizeConsentCategories(props.consentCategories),
		dryRun,
		forceGPC: props.forceGPC ?? false,
		gpp: normalizeGpp(props.gpp),
		iab: normalizeIab(props.iab),
		integrations: normalizeIntegrations(props.integrations),
		privacyTrackingDomains,
		projectUrl,
		property: normalizeOptionalText(props.property, 'property'),
		skipNativeBuildCheck: props.skipNativeBuildCheck ?? false,
		vendors: normalizeVendors(props.vendors),
	};
};
