import type { AllConsentNames, StorageConfig } from '@inth/sdk/engine';
import type { ConsentRequestHeaderInputs } from '@inth/sdk/schema/types';
import type { V3Manifest } from '@inth/sdk/schema/v3';

import type { SvelteConsentMode } from '../manager-options.model';

/**
 * How the request is read: the consent cookie name and explicit
 * geo/language overrides. Shared by `inthHandle` and `loadConsent`.
 */
export interface ConsentRequestOptions {
	/**
	 * Cookie name holding persisted consent. Defaults to `inth_v4`.
	 */
	cookieName?: string;
	/** Force the resolved country, ignoring geo headers. */
	country?: string;
	/** Force the resolved region, ignoring geo headers. */
	region?: string;
	/** Force the resolved language, ignoring `Accept-Language`. */
	language?: string;
	/** Cookie storage config (`crossSubdomain` / `defaultDomain`) matching the browser. */
	storageConfig?: StorageConfig;
}

/**
 * How a visitor is resolved: `manifest()` (a handle with no mode),
 * `hosted()` or `testing()`. @internal
 */
export type KitMode = SvelteConsentMode;

/**
 * What {@link inthHandle} stores on `event.locals.inth`.
 *
 * `inputs` is the normalized geo/language/GPC context the handle derived from
 * the request, kept so downstream loads and route handlers do not re-parse
 * headers. `mode`, `projectUrl`, `proxy`, `routePrefix` and `snapshot` are
 * the handle's options, for `loadConsent` and `createConsentRoute`.
 */
export interface InthLocals {
	/** Normalized country / region / language / GPC for this request. */
	inputs: ConsentRequestInputs;
	/** How `loadConsent` resolves the visitor. */
	mode: KitMode;
	/** The Inth backend, when the handle was given one. */
	projectUrl?: string;
	/** Prefix of the app's consent route, such as `/api/inth`. */
	routePrefix?: string;
	/** The browser saves consent through the consent route. */
	proxy?: true;
	/** A schema-3 manifest that replaces the one the build downloaded. */
	snapshot?: V3Manifest;
	/**
	 * The cookie name the handle read, when it was given one.
	 */
	cookieName?: string;
	/** Cookie storage config (`crossSubdomain` / `defaultDomain`) from the handle. */
	storageConfig?: StorageConfig;
	/**
	 * The categories of the handle's `scripts`, `vendors`, `networkBlocker`
	 * and `consentCategories`, when it was given any.
	 */
	consentCategories?: AllConsentNames[];
	/**
	 * Set while SvelteKit prerenders: the page is shared between visitors,
	 * so `loadConsent` makes no upstream call and carries no visitor state.
	 */
	shared?: true;
}

/** Normalized consent request context. Re-exported for `App.Locals` users. */
export type ConsentRequestInputs = ConsentRequestHeaderInputs;
