/**
 * Server-side consent resolution for one request, written once for every
 * server adapter.
 *
 * A server render needs the visitor's consent state before it can decide
 * whether the banner is in the HTML. This module turns the facts an adapter
 * reads natively (headers, the cookie, the request URL, whether the render
 * is shared) into the JSON-serializable state the client hydrates from:
 *
 * 1. **Request read.** Stored records from the consent cookie, and geo,
 *    language and GPC through the one shared extractor, so every adapter
 *    reads `x-inth-gpc` before `sec-gpc` and leaves an absent signal
 *    `undefined`.
 * 2. **Mode.** An inline manifest or a manifest URL resolves `/v1/consent/init`
 *    locally with {@link resolveConsentInit}; hosted mode asks a backend
 *    `/v1/consent/init`; offline mode resolves bundled policy rules.
 * 3. **Target.** A relative URL resolves against the request with the one
 *    trust rule in `request-origin.model.ts`. A render never fetches the app's own
 *    consent routes over the network (the self-route guard); an adapter
 *    with an in-process fetch reaches them through it instead.
 * 4. **Forwarding.** Upstream requests carry only what the backend needs.
 *    See {@link ResolveRequestConsentOptions.forwardHeaders} for the rule.
 * 5. **Budget.** One deadline for the whole resolution. Past it the render
 *    gets the request-only state and the browser resolves the policy.
 * 6. **Merge.** The init folds into the request-only state, with the full
 *    vendor list deferred to a reference wherever the browser can fetch it.
 *
 * A shared render (prerendered or cached HTML served to every visitor)
 * reads no visitor facts, carries no records, clock, privacy signal or
 * experiment arm, and skips the hosted and manifest prefetch. Offline mode
 * still resolves, because it resolves without visitor input in the browser
 * too.
 *
 * Server-only: it resolves init with every bundled translation.
 */

import {
	appendJourneyParams,
	CONSENT_EXPERIMENT_HEADER,
	CONSENT_REQUEST_HEADER_NAMES,
	consentInputsToOverrides,
	extractConsentRequestInputs,
	formatExperimentHeader,
	getIpAddress,
	GPC_HEADERS,
	isSpeculativeRequest,
	journeyDomainFrom,
	POLICY_CONTRACT_VERSION,
} from '@inth/sdk-schema/types';
import type {
	ConsentManifest,
	ConsentRequestHeaderInputs,
	InitOutput,
	ResolveInitFromManifestInputs,
	SessionJourney,
	UserConsent,
} from '@inth/sdk-schema/types';

import type {
	FirstPaintInput,
	FirstPaintRequest,
	FirstPaintResolver,
	KernelConfig,
} from '../consent-kernel.model';
import type { StorageConfig } from '../libs/cookie/cookie.model';
import { readCookieValueFromHeader } from '../libs/cookie/read-cookie-value-from-header';
import { registrableRootDomainOf } from '../libs/cookie/registrable-domain';
import { experimentArmRef } from '../libs/experiment';
import type { ExperimentState, ServerExperiment } from '../libs/experiment';
import { readHeader, toHeaders } from '../libs/http-headers.model';
import { isCleartextRemoteURL } from '../libs/identity-headers.model';
import { inthProtocolHeaders } from '../libs/inth-protocol-headers';
import { inthVersionHeaders, sdkHeaders } from '../libs/inth-version-header';
import { createJourneyId } from '../libs/journey.store';
import type { ConsentJourneyOption, JourneyState } from '../libs/journey.store';
import {
	DEFAULT_RESOLVE_TIMEOUT_MS,
	ManifestUnavailableError,
	withResolutionBudget,
} from '../libs/manifest-cache-runtime';
import type {
	ManifestCache,
	ManifestFetch,
} from '../libs/manifest-cache-runtime';
import { fetchCachedManifest } from '../libs/manifest-cache-runtime.api';
import { resolveSessionReportProjectUrl } from '../libs/session-report.model';
import {
	isRecordV4CookieValue,
	resolveRecordKey,
	storedValueShowsChoice,
} from '../libs/storage-keys';
import { trimSlash } from '../libs/trim-slash';
import { warnManifestFallback } from '../libs/warn-manifest-fallback';
import {
	MANIFEST_RUNTIME_LEVEL,
	withManifestLevel,
} from '../manifest-runtime/level';
import { readStoredRecordsFromCookieHeader } from '../modules/persistence/persistence-hydrate.store';
import { fetchCachedAdTechProviders } from '../transports/ad-tech-provider-cache.model';
import {
	deferInitGvl,
	deferInitGvlToRoute,
} from '../transports/gvl-reference.model';
import {
	mapInitOutputToInitResponse,
	mergeInitResponseIntoKernelConfig,
} from '../transports/init-output';
import { createOfflineTransport } from '../transports/offline';
import type { OfflineTransportOptions } from '../transports/offline';
import { readApiError } from '../transports/v1/inth-api-error';
import { V1_ROUTES } from '../transports/v1/v1-routes';
import {
	CONSENT_PROXY_FORWARDING_HEADERS,
	filterCookieHeader,
	stripIdentityForCleartext,
} from './consent-proxy.api';
import {
	CONSENT_ROUTE_TIMEOUT_HEADER,
	resolveConsentInit,
} from './consent-route.api';
import type { ConsentRouteFetchGvl } from './consent-route.api';
import {
	resolveRequestProjectUrl,
	resolveRequestOrigin,
} from './request-origin.model';
import type { RequestHeaderSource } from './request-origin.model';
import {
	DEFAULT_CONSENT_ROUTE_PREFIX,
	IN_PROCESS_ORIGIN,
	keepAlive,
	toPathFetch,
	writeConsentInputHeaders,
} from './server-adapter.model';
import { fetchServerGvl } from './server-gvl-cache.api';

/**
 * Marks a hosted request a render sends to its own origin. If a page answers
 * it (an unmounted backend prefix, say) and that page resolves consent too,
 * the second render sees the marker and does not fetch its origin again, so
 * a self-fetch stops after one hop instead of recursing.
 */
const RENDER_REQUEST_HEADER = 'x-inth-render-request';

/**
 * The state a server render hands the client: a `KernelConfig` without the
 * transport (functions do not serialize), plus the experiment it ran and
 * the consent journey it started.
 */
export type RequestConsentState = Omit<KernelConfig, 'transport'> &
	ExperimentState &
	JourneyState;

/** What the adapter read from the request with its framework's own API. */
export interface ConsentRequestFacts {
	/**
	 * The URL the framework resolved the request under (`event.url`,
	 * `request.url`, `Astro.url`). A relative backend URL resolves against
	 * its origin. Without it, the `host` header decides.
	 */
	url?: string | URL;
	headers?: RequestHeaderSource;
	/**
	 * The `Cookie` header, when the framework reads cookies apart from the
	 * headers (Next.js `cookies()`). Defaults to the `cookie` header.
	 */
	cookie?: string | null;
	/**
	 * Geo, language and GPC an adapter's middleware already normalized for
	 * this request. Used instead of reading the headers again; explicit
	 * {@link ResolveRequestConsentOptions.overrides} still win.
	 */
	inputs?: ConsentRequestHeaderInputs;
}

/** How the visitor's policy is resolved. */
export type RequestConsentMode = 'hosted' | 'manifest' | 'offline';

/** Configuration for {@link resolveRequestConsent}. */
export interface ResolveRequestConsentOptions {
	/**
	 * Package name of the adapter, such as `@inth/nextjs`. Names the adapter
	 * in session reports and prefixes errors.
	 */
	adapter: string;
	/** The facts the adapter read from the request. */
	request: ConsentRequestFacts;
	/**
	 * Country, region or language that replace what the request says, from
	 * the adapter's options or configuration. They apply to shared renders
	 * too, because they come from the site rather than the visitor.
	 */
	overrides?: Pick<
		ConsentRequestHeaderInputs,
		'country' | 'language' | 'region'
	>;
	/**
	 * Storage settings the browser persists consent with. Only `storageKey`
	 * matters here: it names the cookie the records are read from.
	 */
	storage?: StorageConfig;
	/**
	 * Signed-in user identity for server-side account consent folding. Only
	 * `externalId` (and optional `identityProvider` / `externalIdType`) is
	 * carried into the boot state; never put an identity token in shared HTML.
	 */
	user?: {
		readonly externalId: string;
		readonly externalIdType?: string;
		readonly identityProvider?: string;
	};
	/**
	 * Resolved `UserConsent` document from `@inth/node` `consents.check()`, or
	 * `null` when signed out. Folded into the server boot snapshot so server
	 * HTML, hydration, and `serverStart` scripts agree. The boot payload
	 * carries the raw document so the client converts it with its own clock
	 * before persisting. When omitted (`undefined`), the server reads account
	 * cookies gated by `user.externalId`.
	 */
	userConsent?: UserConsent | null;
	/** Request clock reused for record validation and hydration. */
	now?: number;
	/**
	 * The HTML this render produces is served to more than one visitor
	 * (prerendered, or cached by a route rule). No visitor fact is read, the
	 * state carries no records, clock, privacy signal or experiment, and the
	 * hosted and manifest prefetch is skipped so the browser resolves the
	 * visitor itself. Offline mode still resolves.
	 */
	shared?: boolean;
	/**
	 * Fields the adapter adds to the request-only state before the init
	 * folds in (Astro's translations and pending flag, for example).
	 */
	seed?: Partial<RequestConsentState>;
	/**
	 * How to resolve the policy. Defaults to `offline` with
	 * {@link offline}, `manifest` with {@link manifest} or
	 * {@link manifestUrl}, `hosted` with {@link initUrl} or
	 * {@link projectUrl}, and the request-only state otherwise.
	 */
	mode?: RequestConsentMode;
	/**
	 * Contract 2: `firstPaintForRequest` from `@inth/sdk-core/session`. With
	 * it, hosted mode relays the contract-2 `/v1/consent/init` (manifest
	 * mode reads the contract-2 manifest table first) and puts the first
	 * paint on `initialFirstPaint`:
	 * gates from the visitor's restrictions alone, the first layer and the
	 * tap outcomes, or grants too with a verified `firstPaintInput.state`.
	 * If `/v1/consent/init` answers a non-schema-3 body or the resolver throws,
	 * `onError` is called and the request-only state is returned with closed
	 * gates and no contract-1 fallback.
	 */
	firstPaint?: FirstPaintResolver;
	/**
	 * The visitor's age, the build's registration and a verified state for
	 * {@link firstPaint}. Without them `/init` is asked for `age=unknown`
	 * with no registration, and no gate opens on a grant.
	 */
	firstPaintInput?: FirstPaintInput;
	/**
	 * Project URL, absolute or `/`-relative. Manifest mode reads
	 * `${projectUrl}/v1/consent/manifest` without a {@link manifestUrl};
	 * hosted mode asks `${projectUrl}/v1/consent/init` without an
	 * {@link initUrl}. Session reports go here only when it is absolute.
	 */
	projectUrl?: string;
	/**
	 * Full manifest URL. Takes precedence over
	 * `${projectUrl}/v1/consent/manifest`.
	 */
	manifestUrl?: string;
	/** An inline manifest: no manifest is fetched. */
	manifest?: ConsentManifest;
	/**
	 * Hosted mode: the init endpoint to ask. Defaults to
	 * `${projectUrl}/v1/consent/init`. Pass the app's own init route together with
	 * {@link localFetch} to resolve through it in-process.
	 */
	initUrl?: string;
	/** Offline mode: the policy rules and copy to resolve with. */
	offline?: OfflineTransportOptions;
	/**
	 * Path prefixes (or absolute URLs) of this app's own consent routes. A
	 * target on the request's origin under one of them is never fetched over
	 * the network: the render would wait on the server that is rendering it,
	 * which deadlocks dev servers, costs a second function invocation on
	 * serverless hosts, and fails behind deployment protection. The render
	 * then gets the request-only state and `onError` hears why. With
	 * {@link localFetch}, a `/`-relative target goes in-process instead.
	 *
	 * Other same-origin targets (a backend mounted in the app, or a rewrite
	 * to one) are fetched. A hosted request to the request's origin is
	 * marked, and a render whose own request carries that mark does not
	 * fetch its origin again, so a prefix that answers with a page cannot
	 * loop.
	 *
	 * @default ['/api/inth']
	 */
	ownRoutes?: readonly string[];
	/**
	 * Fetch that answers this app's own routes in-process when given a path
	 * (SvelteKit `event.fetch`, Nitro `localFetch`). A `/`-relative target is
	 * fetched through it and the request's host never decides the target.
	 */
	localFetch?: ManifestFetch;
	/**
	 * Fetch for absolute upstream URLs. Defaults to `globalThis.fetch`. A
	 * custom fetch keeps the vendor list inline, since the browser cannot
	 * replay it.
	 */
	fetch?: typeof globalThis.fetch;
	/**
	 * Per-framework fetch hint for the manifest request, such as Next.js
	 * `{ next: { revalidate: 300 } }`. Not part of the cache key.
	 */
	manifestFetchInit?: Omit<RequestInit, 'headers' | 'method'>;
	/**
	 * Consent request headers configured on the browser's own `/v1/consent/init`
	 * (`x-inth-country`, ...), applied to the hosted request so server and
	 * browser resolve one policy. Anything outside the consent request
	 * headers is ignored.
	 */
	initHeaders?: Record<string, string>;
	/**
	 * Extra request headers to forward upstream, such as a token a private
	 * backend needs. The forwarding rule:
	 *
	 * - Always: the resolved country, region, language and GPC signal, the
	 *   `user-agent`, and the experiment arm while the visitor has no
	 *   stored choice.
	 * - Hosted mode, only over `https`, to a loopback host, or in-process:
	 *   these headers and, when {@link trustForwardedHeaders} is set, the
	 *   visitor IP as `x-forwarded-for`. No cookie: `/v1` reads none.
	 * - Manifest mode: nothing about the visitor. The manifest is public
	 *   policy data; only these headers and {@link cookieNames} travel, and
	 *   not over cleartext.
	 * - Never: `cookie` or any `forwarded`/`x-forwarded-*` header named
	 *   here.
	 */
	forwardHeaders?: readonly string[];
	/**
	 * Manifest mode: cookies to send with the manifest request, for a
	 * backend that gates `/v1/consent/manifest` on one. None by default.
	 */
	cookieNames?: readonly string[];
	/**
	 * Resolve a relative URL against the request's forwarding headers, and
	 * believe the client IP chain. Only behind a proxy that sets those
	 * headers and drops incoming ones.
	 *
	 * @default false
	 */
	trustForwardedHeaders?: boolean;
	/**
	 * Longest the render waits for the policy, in milliseconds, counted
	 * from the start of the resolution. `false` or `Infinity` waits for the
	 * upstream's own timeout. Any other value that is not a finite,
	 * non-negative number uses the default.
	 *
	 * @default 500
	 */
	timeoutMs?: number | false;
	/**
	 * Keeps work that outlives the render alive: session reports, manifest
	 * refreshes, and a resolution the budget stopped waiting for. The
	 * promise never rejects.
	 */
	waitUntil?: (task: Promise<void>) => void;
	/**
	 * The provider's `journey`. A render reports `'page'` either way; `false`
	 * starts none, and the state's `journey` is then `null` so the browser
	 * sends none either.
	 *
	 * @default 'page'
	 */
	journey?: ConsentJourneyOption;
	/**
	 * The banner experiment with this request's arm. While the visitor has
	 * no stored choice, the hosted `/v1/consent/init` or the session report carries the
	 * arm. The state carries the experiment either way, except in a shared
	 * render.
	 */
	experiment?: ServerExperiment;
	/**
	 * Manifest mode: same-origin init route that serves versioned public
	 * vendor lists. A deferred list points there; without it, at the
	 * public list URL.
	 */
	gvlRoute?: string;
	/** Replaces the default vendor-list loader in manifest mode. */
	fetchGvl?: ConsentRouteFetchGvl;
	/** Manifest cache to read through. Defaults to the process cache. */
	cache?: ManifestCache;
	/**
	 * Hears every failure the render recovered from, with the URL involved.
	 * The resolution itself never throws.
	 */
	onError?: (error: unknown, url: string | undefined) => void;
}

/** What {@link readRequestConsent} derives from the request alone. */
export interface RequestConsentRead {
	/** The request-only state: records, overrides, privacy signal, clock. */
	state: RequestConsentState;
	/** Geo, language and GPC for this request. */
	inputs: ConsentRequestHeaderInputs;
}

/** A failure the resolution recovered from, with the URL it involved. */
class RequestConsentError extends Error {
	readonly url: string | undefined;

	constructor(message: string, url: string | undefined, cause?: unknown) {
		super(message, cause === undefined ? undefined : { cause });
		this.name = 'RequestConsentError';
		this.url = url;
	}
}

/** `country`, `region` and `language` set on `overrides`, dropping the rest. */
const configuredOverrides = function configuredOverrides(
	overrides: ResolveRequestConsentOptions['overrides']
): ConsentRequestHeaderInputs {
	const inputs: ConsentRequestHeaderInputs = {};
	if (overrides?.country) {
		inputs.country = overrides.country;
	}
	if (overrides?.region) {
		inputs.region = overrides.region;
	}
	if (overrides?.language) {
		inputs.language = overrides.language;
	}
	return inputs;
};

const readInputs = function readInputs(
	options: ResolveRequestConsentOptions
): ConsentRequestHeaderInputs {
	const configured = configuredOverrides(options.overrides);
	if (options.shared) {
		return configured;
	}
	const { request } = options;
	if (request.inputs) {
		return { ...request.inputs, ...configured };
	}
	return extractConsentRequestInputs(
		(request.headers ?? {}) as Headers,
		configured
	);
};

/**
 * The request-only half of {@link resolveRequestConsent}: stored records
 * from the consent cookie, and geo, language and GPC from the headers, with
 * no network work. A shared render reads none of it.
 *
 * @returns The request-only state and the inputs it was derived from.
 * @example
 * ```ts
 * const { state } = readRequestConsent({ adapter, request: { headers } });
 * ```
 */
export const readRequestConsent = function readRequestConsent(
	options: ResolveRequestConsentOptions
): RequestConsentRead {
	const inputs = readInputs(options);
	const state: RequestConsentState = { ...options.seed };
	if (!options.shared) {
		const now = options.now ?? Date.now();
		const cookie =
			options.request.cookie ?? readHeader(options.request.headers, 'cookie');
		const records = readStoredRecordsFromCookieHeader(
			cookie ?? undefined,
			options.storage,
			now
		);
		const externalId = options.user?.externalId;
		if (externalId) {
			const initialUser: NonNullable<RequestConsentState['initialUser']> = {
				externalId,
			};
			if (options.user?.identityProvider) {
				initialUser.identityProvider = options.user.identityProvider;
			}
			if (options.user?.externalIdType) {
				initialUser.externalIdType = options.user.externalIdType;
			}
			state.initialUser = initialUser;
			if (
				records.accountLayer &&
				records.accountLayer.externalId !== externalId
			) {
				delete records.accountLayer;
			}
			if (options.userConsent === null) {
				state.initialUserConsent = null;
				delete records.accountLayer;
			} else if (
				options.userConsent !== undefined &&
				options.userConsent.sync?.externalId === externalId
			) {
				state.initialUserConsent = options.userConsent;
			}
		} else {
			delete records.accountLayer;
			if (options.userConsent === null) {
				state.initialUserConsent = null;
			}
		}
		state.initialRecords = records;
		state.initialPrivacySignals = { gpc: inputs.gpc };
		state.now = now;
	}
	const overrides = consentInputsToOverrides({ ...inputs, gpc: undefined });
	if (Object.keys(overrides).length > 0) {
		state.initialOverrides = {
			...state.initialOverrides,
			...overrides,
		};
	}
	return { inputs, state };
};

/**
 * The render budget in milliseconds, or `undefined` for none. Only `false`
 * and `Infinity` turn it off; a value that is not a finite, non-negative
 * number must not do it silently, nor make the budget zero, so it gets the
 * 500 ms default.
 *
 * @param value - A configured `timeoutMs`.
 * @returns The budget, or `undefined` when there is none.
 */
export const resolveRenderBudgetMs = function resolveRenderBudgetMs(
	value: number | false | undefined
): number | undefined {
	if (value === false || value === Number.POSITIVE_INFINITY) {
		return undefined;
	}
	if (value === undefined || !Number.isFinite(value) || value < 0) {
		return DEFAULT_RESOLVE_TIMEOUT_MS;
	}
	return value;
};

const resolveMode = function resolveMode(
	options: ResolveRequestConsentOptions
): RequestConsentMode | undefined {
	if (options.mode) {
		return options.mode;
	}
	if (options.offline) {
		return 'offline';
	}
	if (options.manifest || options.manifestUrl) {
		return 'manifest';
	}
	if (options.initUrl || options.projectUrl) {
		return 'hosted';
	}
	return undefined;
};

/**
 * The consent journey a render starts, or `undefined` for none. See
 * {@link ResolveRequestConsentOptions.journey}.
 *
 * @param base - The request-only state, for the stored choice.
 * @param read - The request facts, read only when a journey may start.
 * @returns The journey, with the site's hostname when known; `null` when
 *   this render resolves the page without one, so the browser must send
 *   none; `undefined` when the browser resolves the page itself and starts
 *   its own.
 */
const startServerJourney = function startServerJourney(
	options: ResolveRequestConsentOptions,
	mode: RequestConsentMode | undefined,
	base: RequestConsentState,
	hasStoredV4Choice: boolean,
	read: () => { domain: string | undefined; speculative: boolean }
): SessionJourney | null | undefined {
	if (options.shared || !mode || mode === 'offline') {
		return undefined;
	}
	const enabled = options.journey !== false;
	// A manifest render reports only to an absolute backend; without one no
	// report would carry the id, and a save carrying it would link to nothing.
	const unreported =
		mode === 'manifest' &&
		!resolveSessionReportProjectUrl({ projectUrl: options.projectUrl });
	if (!enabled || unreported) {
		return null;
	}
	const { domain, speculative } = read();
	// A prefetch or prerender is not reported either.
	const id = speculative ? undefined : createJourneyId();
	if (!id) {
		return null;
	}
	const journey: SessionJourney = {
		id,
		// A server-rendered page is a page journey on both sides, `'tab'` or
		// not: a render cannot read the tab's `sessionStorage`.
		scope: 'page',
		// A persisted answer: a choice or a notice dismissal.
		storedChoice: Boolean(
			base.initialRecords?.choice ||
			base.initialRecords?.noticeDismissal ||
			hasStoredV4Choice
		),
	};
	if (domain) {
		journey.domain = domain;
	}
	return journey;
};

const isPath = (url: string): boolean =>
	url.startsWith('/') && !url.startsWith('//');

/** Whether `pathname` is `prefix` or below it, segment-aware. */
const isBelow = function isBelow(pathname: string, prefix: string): boolean {
	const normalized = trimSlash(prefix);
	return (
		normalized !== '' &&
		(pathname === normalized || pathname.startsWith(`${normalized}/`))
	);
};

/** A resolved upstream target and the fetch that reaches it. */
interface Target {
	/** Absolute URL, or the path for an in-process target. */
	url: string;
	fetch: ManifestFetch;
	/** Answered by the adapter's in-process fetch. */
	inProcess: boolean;
	/** Fetched over the network from the request's own origin. */
	sameOrigin: boolean;
}

/** What {@link fetchRequestInit} changes about a hosted init. */
interface InitRequestRules {
	/**
	 * Whether init gets the request's full `Accept-Language`, so the backend
	 * can fall back to the visitor's next language, in place of the primary
	 * one, unless an override sets the language.
	 */
	relayRequest?: boolean;
}

const hasStoredV4CookieChoice = (
	options: ResolveRequestConsentOptions
): boolean => {
	if (options.shared) {
		return false;
	}
	const requestCookie =
		options.request.cookie ??
		readHeader(options.request.headers, 'cookie') ??
		undefined;
	const raw = readCookieValueFromHeader(
		requestCookie,
		resolveRecordKey(options.storage)
	);
	return (
		raw !== undefined &&
		isRecordV4CookieValue(raw) &&
		storedValueShowsChoice(raw, 'cookie')
	);
};

/**
 * {@link resolveRequestConsent}, telling `onHostedAnswer` what a hosted
 * `/v1/consent/init` answered.
 */
const resolveRequest = async function resolveRequest(
	options: ResolveRequestConsentOptions,
	onHostedAnswer?: (answer: RequestInitAnswer) => void,
	{ relayRequest = false }: InitRequestRules = {}
): Promise<RequestConsentState> {
	const { inputs, state: base } = readRequestConsent(options);
	const mode = resolveMode(options);
	const initMode = (target: Target) => {
		if (mode === 'manifest') {
			return 'manifest';
		}
		return target.sameOrigin || target.inProcess ? 'proxy' : 'hosted';
	};
	const trust = options.trustForwardedHeaders === true;
	let visitorHeaders: Headers | undefined;
	const readVisitorHeaders = (): Headers => {
		visitorHeaders ??= toHeaders(options.request.headers);
		return visitorHeaders;
	};
	const requestOrigin = (): string | null =>
		resolveRequestOrigin({
			headers: options.request.headers,
			requestUrl: options.request.url,
			trustForwardedHeaders: trust,
		});
	const hasStoredV4Choice = hasStoredV4CookieChoice(options);
	const journey = startServerJourney(
		options,
		mode,
		base,
		hasStoredV4Choice,
		() => ({
			domain: journeyDomainFrom(requestOrigin()),
			speculative: isSpeculativeRequest(readVisitorHeaders()),
		})
	);
	const carry = function carry(
		state: RequestConsentState
	): RequestConsentState {
		const carried: RequestConsentState =
			options.experiment && !options.shared
				? { ...state, experiment: options.experiment }
				: state;
		// The browser adopts this id, even when the render fell back to the
		// request-only state: its own init then carries it. `null` tells it
		// this page has no journey.
		if (journey === undefined) {
			return carried;
		}
		return { ...carried, journey: journey && { id: journey.id } };
	};
	if (!mode || (options.shared && mode !== 'offline')) {
		return carry(base);
	}

	const budgetMs = resolveRenderBudgetMs(options.timeoutMs);
	const startedAt = Date.now();
	const remaining = (): number | undefined =>
		budgetMs === undefined
			? undefined
			: Math.max(0, budgetMs - (Date.now() - startedAt));
	// Set once the render stops waiting. The browser then resolves the view
	// and reports it, so the abandoned resolution must not report it too.
	let abandoned = false;
	const ownRoutes = options.ownRoutes ?? [DEFAULT_CONSENT_ROUTE_PREFIX];
	const configuredFetch = (): typeof globalThis.fetch =>
		options.fetch ?? globalThis.fetch.bind(globalThis);
	// The experiment arm goes along only while the visitor has no stored
	// choice: a visitor who already chose is not shown the banner, so is
	// not counted toward the arm.
	const arm =
		options.experiment &&
		!options.shared &&
		!base.initialRecords?.choice &&
		!hasStoredV4Choice
			? experimentArmRef(options.experiment)
			: undefined;
	const isOwnRoute = function isOwnRoute(absolute: string): boolean {
		const origin = requestOrigin();
		let target: URL;
		try {
			target = new URL(absolute);
		} catch {
			return false;
		}
		return ownRoutes.some((route) => {
			if (isPath(route)) {
				return target.origin === origin && isBelow(target.pathname, route);
			}
			try {
				const own = new URL(route);
				return (
					target.origin === own.origin && isBelow(target.pathname, own.pathname)
				);
			} catch {
				return false;
			}
		});
	};

	const resolveTarget = function resolveTarget(url: string): Target {
		if (options.localFetch && isPath(url)) {
			return {
				fetch: options.localFetch,
				inProcess: true,
				sameOrigin: false,
				url,
			};
		}
		const absolute = resolveRequestProjectUrl(url, {
			headers: options.request.headers,
			requestUrl: options.request.url,
			trustForwardedHeaders: trust,
		});
		if (absolute && options.localFetch) {
			// A URL on this app's own origin is answered in-process too.
			const parsed = new URL(absolute);
			if (parsed.origin === requestOrigin()) {
				return {
					fetch: options.localFetch,
					inProcess: true,
					sameOrigin: false,
					url: `${parsed.pathname}${parsed.search}`,
				};
			}
		}
		if (!absolute) {
			throw new RequestConsentError(
				`${options.adapter}: ${url} could not be resolved for this request; pass an absolute URL or make sure the request URL or host header reaches the server.`,
				url
			);
		}
		if (isOwnRoute(absolute)) {
			throw new RequestConsentError(
				`${options.adapter}: ${absolute} is this app's own consent route; a server render does not fetch itself. Point the server at the upstream backend or manifest instead.`,
				absolute
			);
		}
		const sameOrigin = new URL(absolute).origin === requestOrigin();
		if (
			sameOrigin &&
			readHeader(options.request.headers, RENDER_REQUEST_HEADER) !== undefined
		) {
			throw new RequestConsentError(
				`${options.adapter}: this request came from a server render on this origin, so the render it started does not fetch ${absolute} again. A page answered that render's request; check that the backend URL reaches the backend.`,
				absolute
			);
		}
		return {
			fetch: configuredFetch() as ManifestFetch,
			inProcess: false,
			sameOrigin,
			url: absolute,
		};
	};

	/** Caller-named headers, minus cookies and hop-chain headers. */
	const namedHeaders = function namedHeaders(): Record<string, string> {
		const named: Record<string, string> = {};
		for (const name of options.forwardHeaders ?? []) {
			const lower = name.toLowerCase();
			if (lower === 'cookie' || CONSENT_PROXY_FORWARDING_HEADERS.has(lower)) {
				continue;
			}
			const value = readHeader(options.request.headers, lower);
			if (value) {
				named[lower] = value;
			}
		}
		return named;
	};

	const resolverInputs = (): ResolveInitFromManifestInputs => ({
		country: inputs.country ?? null,
		gpc: inputs.gpc,
		language: inputs.language ?? 'en',
		manifestLevel: MANIFEST_RUNTIME_LEVEL,
		region: inputs.region ?? null,
	});

	/**
	 * Credentials for the manifest request: only caller-named headers and
	 * `cookieNames` cookies, and nothing identifying over cleartext.
	 */
	const manifestCredentials = function manifestCredentials(
		source: Target
	): Record<string, string> | undefined {
		const collected = namedHeaders();
		const cookie = readHeader(options.request.headers, 'cookie');
		const scoped =
			cookie && options.cookieNames
				? filterCookieHeader(cookie, options.cookieNames)
				: undefined;
		if (scoped) {
			collected.cookie = scoped;
		}
		const credentials = source.inProcess
			? collected
			: stripIdentityForCleartext(collected, source.url);
		return credentials && Object.keys(credentials).length > 0
			? credentials
			: undefined;
	};

	/** The manifest through the process cache, and what was sent for it. */
	// The manifest URL the last read failed on: only that failure falls
	// back to `/v1/consent/init`, not a missing or misconfigured source.
	let manifestSource: string | undefined;
	let unavailableManifest: string | undefined;
	const loadManifest = async function loadManifest(): Promise<{
		manifest: ConsentManifest;
		credentials: Record<string, string> | undefined;
	}> {
		if (options.manifest) {
			return { credentials: undefined, manifest: options.manifest };
		}
		const sourceUrl =
			options.manifestUrl ??
			(options.projectUrl
				? withManifestLevel(
						`${trimSlash(options.projectUrl)}${V1_ROUTES.manifest}`
					)
				: undefined);
		if (!sourceUrl) {
			throw new RequestConsentError(
				`${options.adapter}: pass projectUrl or manifestUrl.`,
				undefined
			);
		}
		const source = resolveTarget(sourceUrl);
		const credentials = manifestCredentials(source);
		manifestSource = source.url;
		try {
			const { manifest } = await fetchCachedManifest({
				cache: options.cache,
				fetch: source.inProcess ? toPathFetch(source.fetch) : source.fetch,
				headers: credentials,
				init: options.manifestFetchInit,
				onBackgroundRevalidate: options.waitUntil,
				sourceUrl: source.inProcess
					? `${IN_PROCESS_ORIGIN}${source.url}`
					: source.url,
				timeoutMs: remaining(),
			});
			return { credentials, manifest };
		} catch (error) {
			unavailableManifest = manifestSource;
			throw new RequestConsentError(
				`${options.adapter}: the manifest at ${source.url} could not be read.`,
				source.url,
				error
			);
		}
	};

	const loadGvlFor = function loadGvlFor(manifest: ConsentManifest) {
		const reference = manifest.iab?.gvl;
		if (!reference) {
			return undefined;
		}
		return (language: string) =>
			options.fetchGvl
				? options.fetchGvl({ fetch: configuredFetch(), language, reference })
				: fetchServerGvl({
						fetch: options.fetch as ManifestFetch | undefined,
						headers: inthProtocolHeaders,
						label: options.adapter,
						language,
						url: reference.url,
					});
	};

	const deferList = function deferList(
		payload: InitOutput,
		listURL: string
	): InitOutput {
		return options.gvlRoute
			? deferInitGvlToRoute(payload, options.gvlRoute)
			: (deferInitGvl(payload, listURL) as InitOutput);
	};

	const resolveFromManifest =
		async function resolveFromManifest(): Promise<RequestConsentState> {
			const { credentials, manifest } = await loadManifest();
			const reference = manifest.iab?.gvl;
			const payload = await resolveConsentInit({
				inputs: resolverInputs(),
				loadAdTechProviders: (providerReference) => {
					// A relative endpoint is this app's own route; resolve it as
					// the manifest source is.
					const target = resolveTarget(providerReference.url);
					return fetchCachedAdTechProviders({
						fetch: target.fetch as typeof globalThis.fetch,
						headers: inthProtocolHeaders,
						reference: { ...providerReference, url: target.url },
					});
				},
				loadGvl: loadGvlFor(manifest),
				manifest,
				report: {
					abandoned: () => abandoned,
					adapter: options.adapter,
					experiment: arm,
					fetch: options.fetch,
					headers: readVisitorHeaders(),
					journey: journey ?? undefined,
					// As configured, not request-resolved: a relative backend
					// is this app's proxy, which means no report.
					projectUrl: options.projectUrl,
					source: 'render',
					waitUntil: options.waitUntil,
				},
			});
			// The list stays inline when the browser could not fetch it the same
			// way: a caller's own fetch, or a manifest read with credentials.
			const deferred =
				reference && !options.fetch && !options.fetchGvl && !credentials
					? deferList(payload, reference.url)
					: payload;
			return mergeInitResponseIntoKernelConfig(
				base,
				mapInitOutputToInitResponse(
					deferred,
					inputs.gpc === undefined ? {} : { 'sec-gpc': inputs.gpc ? '1' : '0' },
					{ producerContract: POLICY_CONTRACT_VERSION }
				)
			);
		};

	/**
	 * What identifies the visitor on a hosted init, only over a secure hop:
	 * caller-named headers and the trusted client IP. No cookie: `/v1` reads
	 * none.
	 */
	const identityHeaders = function identityHeaders(
		target: Target
	): Record<string, string> {
		if (!(target.inProcess || !isCleartextRemoteURL(target.url))) {
			return {};
		}
		const headers = namedHeaders();
		const clientIp = trust
			? getIpAddress(readVisitorHeaders(), { masking: false })
			: null;
		if (clientIp) {
			headers['x-forwarded-for'] = clientIp;
		}
		return headers;
	};

	/**
	 * A network `/v1/consent/init` names the page's origin, as the browser's own would,
	 * so the backend's session report gets the journey's domain. An Origin
	 * the request already sets is kept, and an in-process route reads the
	 * host from the request itself.
	 */
	const nameThePage = function nameThePage(
		headers: Record<string, string>,
		target: Target
	): void {
		if (!journey || target.inProcess || headers.origin !== undefined) {
			return;
		}
		const origin = requestOrigin();
		if (origin) {
			headers.origin = origin;
		}
	};

	/**
	 * Writes the resolved geo, language and GPC, with the request's full
	 * `Accept-Language` in place of the primary language under
	 * {@link InitRequestRules.relayRequest}.
	 */
	const writeInputHeaders = function writeInputHeaders(
		headers: Record<string, string>
	): void {
		writeConsentInputHeaders(headers, inputs);
		const acceptLanguage =
			relayRequest && !options.overrides?.language
				? readHeader(options.request.headers, 'accept-language')
				: null;
		if (acceptLanguage) {
			headers['accept-language'] = acceptLanguage;
		}
	};

	/** The caller's `initHeaders` that name a consent input, except `skip`. */
	const writeInitHeaders = function writeInitHeaders(
		headers: Record<string, string>,
		skip: readonly string[] = []
	): void {
		for (const [name, value] of Object.entries(options.initHeaders ?? {})) {
			const lower = name.toLowerCase();
			if (
				(CONSENT_REQUEST_HEADER_NAMES as readonly string[]).includes(lower) &&
				!skip.includes(lower)
			) {
				headers[lower] = value;
			}
		}
	};

	/** A remote `x-forwarded-for` is the trusted hop chain, not a credential; the named headers are. */
	const identifies = (identity: Record<string, string>): boolean =>
		Object.keys(identity).some((name) => name !== 'x-forwarded-for');

	/** A contract-1 `/v1/consent/init` answer as the page's state. */
	const hostedState = function hostedState(
		payload: InitOutput,
		headers: Record<string, string>,
		target: Target,
		identifying: boolean
	): RequestConsentState {
		// A reference makes the browser ask the same `/v1/consent/init` for the list;
		// it cannot replay a caller's fetch, cookie or private headers.
		const deferred =
			options.fetch || identifying
				? payload
				: (deferInitGvl(payload, target.url, 'init', headers) as InitOutput);
		return mergeInitResponseIntoKernelConfig(
			base,
			mapInitOutputToInitResponse(deferred, headers, {
				producerContract: POLICY_CONTRACT_VERSION,
			})
		);
	};

	const resolveFromHosted =
		async function resolveFromHosted(): Promise<RequestConsentState> {
			const initUrl =
				options.initUrl ??
				(options.projectUrl
					? `${trimSlash(options.projectUrl)}${V1_ROUTES.init}`
					: '');
			const target = resolveTarget(initUrl);
			const headers: Record<string, string> = {
				accept: 'application/json',
				...inthVersionHeaders(),
				...sdkHeaders(options.adapter, initMode(target)),
			};
			const userAgent = readHeader(options.request.headers, 'user-agent');
			if (userAgent) {
				headers['user-agent'] = userAgent;
			}
			const identity = identityHeaders(target);
			const identifying = identifies(identity);
			Object.assign(headers, identity);
			writeInputHeaders(headers);
			writeInitHeaders(headers);
			if (arm) {
				headers[CONSENT_EXPERIMENT_HEADER] = formatExperimentHeader(arm);
			}
			nameThePage(headers, target);
			if (target.sameOrigin) {
				headers[RENDER_REQUEST_HEADER] = '1';
			}
			const left = remaining();
			if (target.inProcess && left !== undefined) {
				// An in-process route may not see an abort; it bounds its own
				// upstream waits by this header instead.
				headers[CONSENT_ROUTE_TIMEOUT_HEADER] = String(Math.floor(left));
			}
			const init: RequestInit = { cache: 'no-store', headers, method: 'GET' };
			if (left !== undefined) {
				// `/v1/consent/init` answers one visitor and is never cached, so a request the
				// render gave up on has nothing left to deliver. An in-process
				// route reads the abort as "the render went away" and leaves the
				// session report to the browser's own init.
				init.signal = AbortSignal.timeout(left);
			}
			let response: Response;
			let payload: InitOutput;
			try {
				// The backend's own session report for this `/v1/consent/init` then carries
				// the journey. The deferred list below keeps the plain URL.
				response = await target.fetch(
					withManifestLevel(
						journey ? appendJourneyParams(target.url, journey) : target.url
					),
					init
				);
				if (!response.ok) {
					throw await readApiError(V1_ROUTES.init, response);
				}
				payload = (await response.json()) as InitOutput;
			} catch (error) {
				throw new RequestConsentError(
					`${options.adapter}: the request to ${target.url} failed (${error instanceof Error ? error.message : String(error)}).`,
					target.url,
					error
				);
			}
			onHostedAnswer?.({
				init: payload,
				requestHeaders: { ...headers },
				responseHeaders: response.headers,
				url: target.url,
			});
			return hostedState(payload, headers, target, identifying);
		};

	const resolveOffline =
		async function resolveOffline(): Promise<RequestConsentState> {
			const transport = createOfflineTransport(options.offline ?? {});
			const response = await transport.init?.({
				overrides: base.initialOverrides ?? {},
				user: base.initialUser ?? null,
			});
			return mergeInitResponseIntoKernelConfig(base, response ?? undefined);
		};

	/**
	 * Manifest mode, falling back to the backend's `/v1/consent/init` with a warning
	 * when the manifest could not be read and time is left. A missing or
	 * misconfigured source stays an error.
	 */
	const resolveFromManifestOrInit =
		async function resolveFromManifestOrInit(): Promise<RequestConsentState> {
			try {
				return await resolveFromManifest();
			} catch (error) {
				const { cause } = error as { cause?: unknown };
				if (
					unavailableManifest === undefined ||
					!(options.initUrl || options.projectUrl) ||
					remaining() === 0 ||
					(cause instanceof ManifestUnavailableError &&
						cause.reason === 'timeout')
				) {
					throw error;
				}
				warnManifestFallback(unavailableManifest, cause ?? error);
				return await resolveFromHosted();
			}
		};

	const resolveWithoutFirstPaint = (): Promise<RequestConsentState> => {
		switch (mode) {
			case 'manifest':
				return resolveFromManifestOrInit();
			case 'offline':
				return resolveOffline();
			default:
				return resolveFromHosted();
		}
	};

	/** The CDN's place as a manifest territory (`US-CA`, `FR`), or `null` when unknown. */
	const manifestPlace = (): { territory: string | null } => {
		const { country, region } = inputs;
		if (!country) {
			return { territory: null };
		}
		if (!region) {
			return { territory: country };
		}
		return {
			territory: region.includes('-') ? region : `${country}-${region}`,
		};
	};

	/**
	 * The headers a contract-2 `/init` is relayed with: the hosted request's,
	 * with no signal whoever names it (`/init`'s body is shared-cached,
	 * api.md §3.7).
	 */
	const firstPaintHeaders = function firstPaintHeaders(
		target: Target,
		identity: Record<string, string>,
		left: number | undefined
	): Record<string, string> {
		const headers: Record<string, string> = {
			accept: 'application/json',
			...inthVersionHeaders(),
		};
		const userAgent = readHeader(options.request.headers, 'user-agent');
		if (userAgent) {
			headers['user-agent'] = userAgent;
		}
		Object.assign(headers, identity);
		writeConsentInputHeaders(headers, { ...inputs, gpc: undefined });
		const acceptLanguage = options.overrides?.language
			? undefined
			: readHeader(options.request.headers, 'accept-language');
		if (acceptLanguage) {
			headers['accept-language'] = acceptLanguage;
		}
		writeInitHeaders(headers, GPC_HEADERS);
		nameThePage(headers, target);
		if (target.sameOrigin) {
			headers[RENDER_REQUEST_HEADER] = '1';
		}
		if (target.inProcess && left !== undefined) {
			headers[CONSENT_ROUTE_TIMEOUT_HEADER] = String(Math.floor(left));
		}
		return headers;
	};

	/**
	 * Contract 2: the render relays `/v1/consent/init` under the
	 * same target, forwarding and budget rules, with no cookie and no
	 * signal upstream, and reads the visitor's restrictions itself.
	 */
	const resolveFirstPaintFromHosted =
		async function resolveFirstPaintFromHosted(
			resolver: FirstPaintResolver
		): Promise<RequestConsentState> {
			const initUrl =
				options.initUrl ??
				(options.projectUrl
					? `${trimSlash(options.projectUrl)}${V1_ROUTES.init}`
					: '');
			const target = resolveTarget(initUrl);
			const route = target.url.lastIndexOf(V1_ROUTES.init);
			if (route < 0) {
				throw new RequestConsentError(
					`${options.adapter}: contract 2 needs the backend's ${V1_ROUTES.init} route, not ${target.url}.`,
					target.url
				);
			}
			const identity = Object.fromEntries(
				Object.entries(identityHeaders(target)).filter(
					([name]) => !(GPC_HEADERS as readonly string[]).includes(name)
				)
			);
			const left = remaining();
			const headers = firstPaintHeaders(target, identity, left);
			const cookie =
				options.request.cookie ?? readHeader(options.request.headers, 'cookie');
			const origin = requestOrigin();
			const hostname = origin ? new URL(origin).hostname : undefined;
			const request: {
				-readonly [K in keyof FirstPaintRequest]: FirstPaintRequest[K];
			} = {
				...options.firstPaintInput,
				backendURL: target.url.slice(0, route),
				fetch: (url, init) =>
					target.fetch(url, {
						...init,
						cache: 'no-store',
						signal: left === undefined ? undefined : AbortSignal.timeout(left),
					}),
				headers,
				hostname,
				language: options.overrides?.language,
				now: base.now,
				request: {
					get: (name) =>
						(name === 'cookie'
							? cookie
							: readHeader(options.request.headers, name)) ?? null,
				},
				rootDomainOf: registrableRootDomainOf,
				sdkMode: initMode(target),
				sdkPackage: options.adapter,
				storageConfig: options.storage,
			};
			if (options.experiment && !options.shared) {
				request.experiment = options.experiment;
			}
			try {
				let firstPaintRequest: FirstPaintRequest = request;
				if (mode === 'manifest') {
					const manifest: { snapshot?: unknown; territory?: string | null } = {
						...manifestPlace(),
					};
					if (options.manifest !== undefined) {
						manifest.snapshot = options.manifest;
					}
					firstPaintRequest = { ...request, manifest };
				}
				const answer = await resolver(firstPaintRequest);
				return { ...base, initialFirstPaint: answer };
			} catch (error) {
				if (remaining() === 0) {
					throw error;
				}
				options.onError?.(error, target.url);
				return base;
			}
		};

	const run = (): Promise<RequestConsentState> => {
		if (
			options.firstPaint &&
			mode !== 'offline' &&
			(options.initUrl || options.projectUrl)
		) {
			return resolveFirstPaintFromHosted(options.firstPaint);
		}
		return resolveWithoutFirstPaint();
	};

	let task: Promise<RequestConsentState> | undefined;
	try {
		task = run();
		return carry(await withResolutionBudget(task, remaining()));
	} catch (error) {
		// Out of budget, whether the race or the request's own abort said so.
		const expired =
			(error instanceof ManifestUnavailableError &&
				error.reason === 'timeout') ||
			remaining() === 0;
		if (expired) {
			abandoned = true;
			if (task) {
				// A manifest fill keeps going and serves the next render.
				keepAlive(options.waitUntil, task);
			}
		}
		options.onError?.(
			error,
			error instanceof RequestConsentError ? error.url : undefined
		);
		return carry(base);
	}
};

/**
 * Resolves the server-side consent state for one request.
 *
 * Never throws and never rejects: an unresolvable URL, a target on the
 * app's own consent routes, a failed or slow upstream all return the
 * request-only state, and `onError` hears about it.
 *
 * @returns The JSON-serializable state the client hydrates from.
 * @example
 * ```ts
 * const state = await resolveRequestConsent({
 *   adapter: '@inth/example',
 *   projectUrl: 'https://consent.example.com',
 *   mode: 'manifest',
 *   request: { headers: request.headers, url: request.url },
 * });
 * ```
 */
export const resolveRequestConsent = function resolveRequestConsent(
	options: ResolveRequestConsentOptions
): Promise<RequestConsentState> {
	return resolveRequest(options);
};

/** What the backend's `/v1/consent/init` answered a hosted request, unmapped. */
export interface RequestInitAnswer {
	/** The response body. */
	init: InitOutput;
	/** The URL asked, or the path for an in-process route. */
	url: string;
	/** The headers sent upstream, after the forwarding rule. */
	requestHeaders: Readonly<Record<string, string>>;
	/** The response's headers, such as its cache status. */
	responseHeaders: Headers;
}

/** Configuration for {@link fetchRequestInit}: the hosted subset. */
export type FetchRequestInitOptions = Omit<
	ResolveRequestConsentOptions,
	| 'cache'
	| 'cookieNames'
	| 'fetchGvl'
	| 'gvlRoute'
	| 'manifest'
	| 'manifestFetchInit'
	| 'manifestUrl'
	| 'mode'
	| 'offline'
	| 'seed'
>;

/**
 * Asks the backend's `/v1/consent/init` for one request, as
 * {@link resolveRequestConsent} does in hosted mode (the same target,
 * forwarding and budget rules), and returns the answer as received rather
 * than folded into a consent state. The visitor's full `Accept-Language` is
 * sent in place of its primary language, unless `overrides.language` is
 * set.
 *
 * Never throws: when nothing was fetched or the request failed, it returns
 * `undefined` and `onError` hears why.
 *
 * @returns The answer, or `undefined`.
 * @example
 * ```ts
 * const answer = await fetchRequestInit({
 *   adapter: '@inth/react',
 *   projectUrl: 'https://consent.example.com',
 *   request: { headers: request.headers },
 * });
 * ```
 */
export const fetchRequestInit = async function fetchRequestInit(
	options: FetchRequestInitOptions
): Promise<RequestInitAnswer | undefined> {
	let answer: RequestInitAnswer | undefined;
	await resolveRequest(
		{ ...options, firstPaint: undefined, mode: 'hosted' },
		(received) => {
			answer = received;
		},
		{ relayRequest: true }
	);
	return answer;
};
