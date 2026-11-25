'use client';

import type { PresentationAction } from '@inth/sdk/engine';
import type { Theme } from '@inth/sdk/ui/theme';
import type {
	ControllerSession,
	SurfaceController,
	SurfaceRowView,
	SurfaceSource,
	SurfaceState,
} from '@inth/sdk/ui/utils/envelope-controller';
import type { CarrierId } from '@inth/sdk/ui/utils/envelope-surface';
import { createContext, useContext } from 'react';
import type {
	ButtonHTMLAttributes,
	ComponentType,
	ElementType,
	ForwardRefExoticComponent,
	ReactNode,
	RefAttributes,
} from 'react';

import type { BoxProps } from '~/components/shared/primitives/box';
import type { ConsentButtonProps } from '~/components/shared/primitives/button.types';

/** The contract-2 session members the stock components use. */
export interface ReactConsentSession extends ControllerSession {
	// A method, so a session whose `has` takes the narrower `HasTarget` still fits.
	// oxlint-disable-next-line typescript/method-signature-style
	has(target: unknown): boolean;
}

export type SessionSource = SurfaceSource;

/** One look for a `weight: 'equal'` group (§4.6). */
export interface EqualWeight {
	/** The class that sizes a group holding equal actions alike. */
	groupClass: (group: readonly string[]) => string | undefined;
	/** The variant and mode every equal action renders with. */
	shared: (
		action: string
	) => Pick<ConsentButtonProps, 'mode' | 'variant'> | undefined;
}

export interface SessionRightLinkProps extends Omit<
	ButtonHTMLAttributes<HTMLButtonElement>,
	'children' | 'type'
> {
	control: string;
	controlRight?: string;
	right?: string;
	children?: ReactNode;
	asChild?: boolean;
	noStyle?: boolean;
}

/** A settings row, drawn with the accordion's own trigger row and switch. */
export interface SessionRowProps {
	row: SurfaceRowView;
	noStyle: boolean | undefined;
	Trigger: ElementType;
	Switch: ElementType;
}

/**
 * The contract-2 renderers `ConsentSessionProvider` hands the stock
 * components, so a contract-1 page loads none of them.
 */
export interface SessionParts {
	Links: ForwardRefExoticComponent<
		Omit<BoxProps, 'slotKey'> & {
			layer: 'first' | 'settings';
		} & RefAttributes<HTMLDivElement>
	>;
	RightLink: ForwardRefExoticComponent<
		SessionRightLinkProps & RefAttributes<HTMLButtonElement>
	>;
	Row: ComponentType<SessionRowProps>;
	equalWeight: (
		state: { equal?: readonly string[]; primaryActions: readonly string[] },
		theme: Theme | undefined
	) => EqualWeight;
	bannerText: (
		session: SessionSurface,
		which: 'title' | 'body',
		children: ReactNode
	) => { content: ReactNode; lang?: string; dir?: 'ltr' | 'rtl' };
}

/** A ref callback that binds or observes one element; make one per element instance. */
export type ElementRef = (element: Element | null) => void;

/**
 * What `ConsentSessionProvider` gives the stock components: the shared
 * controller's state (impl/sdk.md §4.2) and its actions, each bound to the
 * view this state rendered (§3.4 rule 3).
 */
export interface SessionSurface extends SurfaceState {
	readonly session: ReactConsentSession;
	readonly controller: SurfaceController;
	readonly parts: SessionParts;
	act: (action: PresentationAction, source: SessionSource) => void;
	press: (
		control: string,
		options?: { source?: SessionSource; value?: boolean }
	) => void;
	pressRight: (control: string, source: SessionSource, right?: string) => void;
	lift: (control: string, right?: string) => void;
	confirmLift: () => void;
	cancelLift: () => void;
	close: () => void;
	toggle: (control: string, value: boolean) => void;
	openSettings: () => void;
	/** A new ref callback binding an element to `control` for the render check. */
	bindRef: (control: string) => ElementRef;
	/** A new ref callback delivering `carrier`'s notices once the element is visible. */
	carrierRef: (carrier: CarrierId) => ElementRef;
}

export const SessionSurfaceContext = createContext<SessionSurface | null>(null);

/** The session surface, or `null` outside `ConsentSessionProvider` (contract 1). */
export const useSessionSurface = (): SessionSurface | null =>
	useContext(SessionSurfaceContext);
