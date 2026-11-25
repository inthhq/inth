/**
 * Where the contract-2 kernel and session register how gates are read:
 * `has`, and the gate a script, network rule, tag or iframe waits for
 * (impl/sdk.md §3.5, §3.9). `hasIn`, the script loader, the blockers and
 * the tag activators reach them here without importing them, so a
 * contract-1 page carries none of it. They are registered before the
 * kernel publishes a contract-2 snapshot (`./contract-two-has`).
 */

import type { Script } from '../libs/script-loader/types';
import type {
	DeclarationGate,
	GateDeclaration,
	LoaderRule,
} from '../modules/gate-key';
import type { ConsentKernel, ConsentSnapshot } from '../types';
import type { GateSource, HasTarget, LegacyCondition } from './has';

/** How contract-2 gates answer `has`. */
export type ContractTwoHas = (
	source: GateSource | ConsentSnapshot,
	target: HasTarget | LegacyCondition
) => boolean;

/** The snapshot fields a declaration's gate is read from. */
export type DeclarationSnapshot = Pick<
	ConsentSnapshot,
	'codeServices' | 'gates' | 'policy' | 'registration'
> &
	Partial<Pick<ConsentSnapshot, 'session'>>;

/** The snapshot fields a tag's gate is read from. */
export type TagSnapshot = Pick<ConsentSnapshot, 'gates' | 'policy'>;

export interface ContractTwoGates {
	/** `has` over the gates (`./gate-has`). */
	readonly has: ContractTwoHas;
	/** The gate a script or network rule declares (`../modules/gate-key`). */
	readonly declaration: (
		declaration: GateDeclaration,
		snapshot: DeclarationSnapshot
	) => DeclarationGate;
	/**
	 * Whether an inert `<script>` tag may run now; one that never can is
	 * marked and reported (`../modules/tag-gate`).
	 */
	readonly scriptTag: (
		element: Element,
		snapshot: TagSnapshot,
		source: string
	) => boolean;
	/** Whether an iframe carries no gate attribute or its gate is open. */
	readonly frameOpen: (iframe: Element, snapshot: TagSnapshot) => boolean;
	/** Applies an iframe's gate to its source and `srcdoc`. */
	readonly reconcileFrame: (
		iframe: HTMLIFrameElement,
		snapshot: TagSnapshot
	) => void;
	/**
	 * Holds a gated frame's source before it loads while `kernel`'s
	 * snapshot is contract 2 (`../modules/iframe-blocker/guard`). Returns
	 * the function that stops.
	 */
	readonly guardFrames: (
		kernel: Pick<ConsentKernel, 'getSnapshot'>,
		onShadowRoot: (root: ShadowRoot) => void
	) => () => void;
	/** The catalogue loader rule a script loads on (`../modules/catalogue-rule`). */
	readonly loaderRule: (script: Script) => LoaderRule | undefined;
	/** Keeps a catalogue loader rule on a resolved copy of a script. */
	readonly inheritLoaderRule: (from: Script, to: Script) => void;
}

let registered: ContractTwoGates | null = null;

/** @internal */
export const registerContractTwoGates = function registerContractTwoGates(
	gates: ContractTwoGates
): void {
	registered = gates;
};

/** The registered readers, or `null` on a page that never ran contract 2. @internal */
export const contractTwoGates = (): ContractTwoGates | null => registered;

/**
 * Contract 2: whether an inert `<script>` tag may run now. A tag whose
 * purpose its service does not serve, or whose service the policy does not
 * name, never runs: it is marked `invalid` or `unknown-service` and a
 * console warning names it once. No tag runs while nothing is registered.
 *
 * @param source - The package that reports the warning.
 * @internal
 */
export const isTagAllowedUnderPolicy = function isTagAllowedUnderPolicy(
	element: Element,
	snapshot: TagSnapshot,
	source: string
): boolean {
	return registered?.scriptTag(element, snapshot, source) === true;
};

/**
 * Contract 2: whether an iframe carries no gate attribute or its gate is
 * open; `false` while nothing is registered.
 *
 * @internal
 */
export const isFrameOpen = function isFrameOpen(
	iframe: Element,
	snapshot: TagSnapshot
): boolean {
	return registered?.frameOpen(iframe, snapshot) === true;
};

/** The gate a declaration waits for; closed while nothing is registered. @internal */
export const readDeclarationGate = (
	declaration: GateDeclaration,
	snapshot: DeclarationSnapshot
): DeclarationGate =>
	registered?.declaration(declaration, snapshot) ?? {
		gate: null,
		open: false,
		operation: null,
	};

/** The registered contract-2 answer; without one, nothing is open. @internal */
export const contractTwoHas: ContractTwoHas = (source, target) =>
	registered?.has(source, target) ?? false;
