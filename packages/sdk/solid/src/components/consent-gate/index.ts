/**
 * The consent gate and its parts.
 *
 * @packageDocumentation
 */
// oxlint-disable oxc/no-barrel-file -- The gate's public entry.
import { ConsentGate as ConsentGateComponent } from './consent-gate';
import { ConsentGateButton } from './consent-gate-button';
import { ConsentGateRoot } from './consent-gate-root';
import { ConsentGateTitle } from './consent-gate-title';
import type { ConsentGateCompoundComponent } from './consent-gate.model';

/**
 * Renders its children only while a consent category is allowed, and a
 * placeholder with a button that opens the consent dialog until then.
 * `noStyle` drops the stock classes, `theme` restyles the stock
 * placeholder and `placeholder` replaces it.
 *
 * It needs an `InthProvider` above it.
 *
 * @example
 * ```tsx
 * <ConsentGate category="marketing">
 *   <iframe src="https://www.youtube.com/embed/MtN1YnoL46Q" />
 * </ConsentGate>
 * ```
 */
export const ConsentGate: ConsentGateCompoundComponent = Object.assign(
	ConsentGateComponent,
	{
		Button: ConsentGateButton,
		Root: ConsentGateRoot,
		Title: ConsentGateTitle,
	}
);

export { ConsentGateButton, ConsentGateRoot, ConsentGateTitle };
export type { ConsentGateButtonProps } from './consent-gate-button';
export type { ConsentGateTitleProps } from './consent-gate-title';
export type {
	ConsentGateCompoundComponent,
	ConsentGateProps,
} from './consent-gate.model';
