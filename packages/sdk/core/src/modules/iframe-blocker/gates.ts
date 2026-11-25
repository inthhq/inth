/**
 * Where the contract-2 kernel and session register how the iframe blocker
 * reads a frame's gate (`../../session/contract-two-has`), so a contract-1
 * page carries none of it. Kept apart from the other gate readers
 * (`../../libs/page-globals`): the blocker imports nothing that a
 * script-tag build places anywhere else.
 */
import type {
	ConsentKernel,
	ConsentSnapshot,
} from '../../consent-kernel.model';

/** One iframe blocker's contract-2 guard. */
export interface FrameWatch {
	/** Registers and gates the frames in the shadow roots it observes. */
	readonly processShadowRoots: () => void;
	readonly stop: () => void;
}

export interface FrameGates {
	/** Applies an iframe's gate to its source and `srcdoc`. */
	readonly reconcileFrame: (
		iframe: HTMLIFrameElement,
		snapshot: Pick<ConsentSnapshot, 'gates' | 'policy'>
	) => void;
	/**
	 * Holds a gated frame's source before it loads while `kernel`'s
	 * snapshot is contract 2 (`./guard`), and hands each shadow root the
	 * page attaches meanwhile to `observe`.
	 */
	readonly watchFrames: (
		kernel: Pick<ConsentKernel, 'getSnapshot'>,
		observe: (root: ShadowRoot) => void,
		register: (iframes: Iterable<HTMLIFrameElement>) => void
	) => FrameWatch;
}

let registered: FrameGates | null = null;

/** @internal */
export const registerFrameGates = function registerFrameGates(
	gates: FrameGates
): void {
	registered = gates;
};

/** The registered frame gates, or `null` on a page that never ran contract 2. */
export const frameGates = (): FrameGates | null => registered;
