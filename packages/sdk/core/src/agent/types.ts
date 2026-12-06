/**
 * The shapes the consent tools read and return. Plain JSON: every value
 * here is sent to a model as is, so fields that are empty or default are
 * left out rather than set to `null` or `false`.
 *
 * @packageDocumentation
 */

import type { ConsentKernel } from '../consent-kernel.model';
import type { ConsentModelContext } from './webmcp';

/** Every action `consent_act` takes. */
export type ConsentAgentAction =
	| 'refuse'
	| 'set'
	| 'save'
	| 'allow'
	| 'optOut'
	| 'dismiss'
	| 'open'
	| 'close'
	| 'later'
	| 'object';

/** One step of `consent_act`. */
export interface ConsentAgentStep {
	readonly action: string;
	readonly args?: readonly unknown[];
}

/** Input of `consent_act`. */
export interface ConsentAgentActInput {
	readonly steps: readonly ConsentAgentStep[];
}

/** Why a category cannot be switched on from this browser. */
export type ConsentAgentLock = 'gpc' | 'opt-out' | 'account';

/** One consent category as the tools show it. */
export interface ConsentAgentCategory {
	/** Stable key, such as `measurement`. */
	readonly name: string;
	/** What the visitor reads, in the visitor's language. */
	readonly label: string;
	/** In effect now. */
	readonly value: boolean;
	/** Always on; cannot be refused. */
	readonly required?: true;
	/** Kept off by a signal or a held opt-out. */
	readonly locked?: ConsentAgentLock;
	/** How many vendors the site lists under it. */
	readonly vendors?: number;
}

/** The sale and sharing right (US), when the site offers it. */
export interface ConsentAgentSale {
	/** Sale and sharing of personal information is allowed now. */
	readonly allowed: boolean;
	readonly lock?: ConsentAgentLock;
}

/** What `consent_snapshot` returns. */
export interface ConsentAgentState {
	/** The consent surface on screen. */
	readonly surface: 'banner' | 'dialog' | 'none';
	/** What the site still needs from the person: a choice, or to read a notice. */
	readonly ask?: 'choice' | 'notice';
	/** The legal model: `opt-in` asks first, `opt-out` runs until refused. */
	readonly model?: 'opt-in' | 'opt-out' | 'iab';
	readonly language?: string;
	readonly title?: string;
	readonly text?: string;
	readonly categories: readonly ConsentAgentCategory[];
	readonly sale?: ConsentAgentSale;
	/** The browser sends Global Privacy Control. */
	readonly gpc?: true;
	/** Under IAB TCF: how many purposes, special features and vendors. */
	readonly iab?: {
		readonly purposes: number;
		readonly specialFeatures: number;
		readonly vendors: number;
	};
	/** A native app owns consent here; the tools only read. */
	readonly ownedBy?: 'app';
	/** The site's consent policy has not loaded yet. */
	readonly loading?: true;
	/** Actions that work now. */
	readonly actions: readonly ConsentAgentAction[];
	/** Actions only the person can complete. */
	readonly needsPerson?: readonly string[];
	/** A choice waits for the person to press Save. */
	readonly waitingFor?: string;
}

/** What `consent_act` returns. */
export interface ConsentAgentActResult {
	readonly ok: boolean;
	/** Steps that finished. */
	readonly done: number;
	/** The step that failed, counted from 1, and why. */
	readonly error?: { readonly step: number; readonly message: string };
	/** The choice only the person can make, in plain words. */
	readonly needsPerson?: string;
	/** The site's dialog is open with that choice ready for the person. */
	readonly handedOff?: true;
	/**
	 * The question to put to the person for the choice only they can make,
	 * with where to answer it, ready to say in the agent's own chat.
	 */
	readonly askPerson?: string;
	/** Categories and vendors whose value changed. */
	readonly changed?: readonly string[];
	/** Something was saved in the consent record. */
	readonly recorded?: true;
	readonly state: Pick<
		ConsentAgentState,
		'surface' | 'ask' | 'categories' | 'sale' | 'waitingFor'
	>;
}

/** Input of `consent_query`. */
export interface ConsentAgentQueryInput {
	/** Words in a vendor's name or id. Empty lists every vendor. */
	readonly text?: string;
	/** Only vendors under this category. */
	readonly category?: string;
	/** Under IAB TCF: list purposes, special features or IAB vendors. */
	readonly within?: 'purposes' | 'features' | 'vendors';
}

/** One vendor in a `consent_query` result. */
export interface ConsentAgentVendor {
	readonly id: string;
	readonly name: string;
	readonly categories: readonly string[];
	/** The vendor may run once its categories are allowed. */
	readonly value: boolean;
	/** The site does not let the person switch it alone. */
	readonly fixed?: true;
}

/** One IAB purpose, special feature or vendor in a `consent_query` result. */
export interface ConsentAgentIABItem {
	/** What a step names it by, such as `purpose 1` or the vendor's name. */
	readonly name: string;
	/** `purpose`, `feature` or `vendor`, with its IAB id. */
	readonly kind: 'purpose' | 'feature' | 'vendor';
	readonly id: number | string;
	/** Consented now. */
	readonly value: boolean;
	/** Also processed under legitimate interest; `object` refuses that. */
	readonly legitimateInterest?: true;
}

/** What `consent_query` returns. */
export interface ConsentAgentQueryResult {
	readonly vendors: readonly ConsentAgentVendor[];
	/** Under IAB TCF: purposes, special features or IAB vendors. */
	readonly iab?: readonly ConsentAgentIABItem[];
	/** How many more matched beyond the ones listed. */
	readonly more?: number;
	readonly error?: string;
}

/**
 * A grant the site's own `allow` callback is asked to approve. The site
 * shows it to the person and resolves `true` only when they confirm.
 */
export interface ConsentAgentGrant {
	/** Plain words for the person, such as "Turn on Measurement". */
	readonly need: string;
	/** Categories switched on. */
	readonly categories: readonly string[];
	/** Vendor ids switched on. */
	readonly vendors: readonly string[];
	/**
	 * Under IAB TCF: every purpose, special feature and vendor switched on,
	 * so the site can show the whole choice before the person confirms.
	 */
	readonly iab?: readonly {
		readonly kind: 'purpose' | 'feature' | 'vendor';
		readonly id: number | string;
		readonly name: string;
	}[];
}

/** Options for {@link createConsentAgent}. */
export interface ConsentAgentOptions {
	/**
	 * Ask the person to approve a grant in the site's own UI. Without it a
	 * grant is handed off: the dialog opens with the choice ready and the
	 * person presses Save. Resolve `true` only on the person's own
	 * confirmation; the record says the agent prepared it.
	 */
	readonly allow?: (
		grant: ConsentAgentGrant,
		context: { readonly signal: AbortSignal }
	) => boolean | Promise<boolean>;
	/** Milliseconds `allow` may wait. Defaults to five minutes. */
	readonly timeout?: number;
	/**
	 * Offer `later`: hide the banner for this page view without recording a
	 * choice. Off by default.
	 */
	readonly later?: boolean;
}

/** The runtime's `agent` option, as an object. */
export interface RuntimeAgentOptions extends ConsentAgentOptions {
	/**
	 * Register the tools with the browser's agent through WebMCP
	 * (`document.modelContext`), when the browser has it. Defaults to `true`.
	 * With only WebMCP, a browser without it loads no tools and the engine
	 * may still load after the page. `false`, or an `allow`, mounts them on
	 * every page view for the site's own assistant (`getConsentAgent`).
	 *
	 * The site's own WebMCP registry or polyfill, anything with
	 * `registerTool`, registers them there instead, on every page view.
	 * Calls through it count as a browser agent's: `allow` is never asked.
	 */
	readonly webmcp?: boolean | ConsentModelContext;
}

/** What the runtime passes to the agent mount. */
export interface RuntimeAgentMountOptions {
	readonly kernel: ConsentKernel;
	readonly agent: RuntimeAgentOptions;
}
