'use client';

import { SESSION_CLASSES } from '@inth/sdk/ui/utils/envelope-styles';
import { isLocked } from '@inth/sdk/ui/utils/envelope-surface';
import type {
	SurfaceControl,
	SurfaceLabel,
} from '@inth/sdk/ui/utils/envelope-surface';
import {
	OPT_OUT_ICON,
	OPT_OUT_ICON_KIND,
} from '@inth/sdk/ui/utils/opt-out-icon';
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';
import { createElement, isValidElement } from 'react';
import type { ReactElement, ReactNode } from 'react';

import type { SessionSurface } from '~/context/session-surface-context';

/** Replaced by the app's bundler. */
declare const process: { env: { NODE_ENV?: string } };
const reported = new Set<string>();

/**
 * Reports, once per control, a prop that tried to replace a locked label
 * (§4.2 locked controls, §5.3): an error in development, ignored either way.
 */
export const refuseOverride = function refuseOverride(
	control: SurfaceControl,
	what: string
): void {
	const key = `${control.id}:${what}`;
	if (process.env.NODE_ENV !== 'production' && !reported.has(key)) {
		reported.add(key);
		console.error(
			`@inth/react: ${control.id} is locked; its ${what} comes from the pack and the override is ignored.`
		);
	}
};

/** `props` without an accessible name a locked control's label would lose to (§4.2 locked controls). */
export const withoutName = function withoutName<T extends object>(
	surface: SessionSurface | null,
	control: SurfaceControl | undefined,
	props: T
): T {
	if (
		!(
			surface &&
			control &&
			isLocked(control, surface.text) &&
			('aria-label' in props || 'aria-labelledby' in props)
		)
	) {
		return props;
	}
	refuseOverride(control, 'accessible name');
	return Object.fromEntries(
		Object.entries(props).filter(
			([key]) => key !== 'aria-label' && key !== 'aria-labelledby'
		)
	) as T;
};

/** A control's label, with `lang` and `dir` when it is in another language than the surface (§5.4). */
export const ControlLabel = ({
	surface,
	control,
	label: resolved,
}: {
	surface: SessionSurface;
	control: SurfaceControl;
	label?: SurfaceLabel | null;
}) => {
	const label =
		resolved === undefined ? surface.text.labelOf(control) : resolved;
	if (!label) {
		return null;
	}
	return label.lang === surface.text.language ? (
		label.text
	) : (
		<span
			lang={label.lang}
			dir={getTextDirection(label.lang)}
		>
			{label.text}
		</span>
	);
};

/**
 * The CPPA opt-out icon in its official colours, for right links that ask
 * for it (§4.6 icon). `always` shows it on any right link, as a persistent
 * privacy link does in every region.
 */
export const OptOutIcon = ({
	always = false,
	control,
}: {
	always?: boolean;
	control: SurfaceControl;
}) =>
	(always && control.kind === 'right-link') ||
	control.icon === OPT_OUT_ICON_KIND ? (
		<svg
			aria-hidden="true"
			focusable="false"
			className={SESSION_CLASSES.optOutIcon}
			data-testid="consent-opt-out-icon"
			viewBox={OPT_OUT_ICON.viewBox}
			width={OPT_OUT_ICON.width}
			height={OPT_OUT_ICON.height}
		>
			{OPT_OUT_ICON.paths.map(({ d, fill }) => (
				<path
					key={d}
					d={d}
					fill={fill}
				/>
			))}
		</svg>
	) : null;

/** The text a locked control renders, whatever `children` says. */
export const lockedChildren = function lockedChildren(
	surface: SessionSurface,
	control: SurfaceControl | undefined,
	children: ReactNode
): ReactNode {
	if (!(control && isLocked(control, surface.text))) {
		return children;
	}
	if (children !== undefined) {
		refuseOverride(control, 'text');
	}
	return (
		<>
			<ControlLabel
				surface={surface}
				control={control}
			/>
			<OptOutIcon control={control} />
		</>
	);
};

/**
 * What a part bound to `control` renders inside it: the pack's text for a
 * locked control, also inside an `asChild` element, whose own accessible
 * name is dropped; `children` otherwise.
 */
export const boundContent = function boundContent(
	surface: SessionSurface | null,
	control: SurfaceControl | undefined,
	children: ReactNode,
	asChild: boolean | undefined,
	label?: ReactNode
): ReactNode {
	if (!(surface && control && isLocked(control, surface.text))) {
		return children ?? label;
	}
	if (!(asChild && isValidElement(children))) {
		return lockedChildren(surface, control, children);
	}
	const child = children as ReactElement<Record<string, unknown>>;
	const { children: own, ...rest } = child.props;
	return createElement(
		child.type,
		{ ...withoutName(surface, control, rest), key: child.key ?? undefined },
		lockedChildren(surface, control, own as ReactNode)
	);
};
