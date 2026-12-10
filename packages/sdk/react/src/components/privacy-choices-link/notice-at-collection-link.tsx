'use client';

import type {
	FirstPaintNoticeAtCollection,
	FirstPaintSignalStatus,
} from '@inth/sdk/session';
import { resolveSafeNoticeHref } from '@inth/sdk/ui/utils/envelope-surface';
import { getTextDirection } from '@inth/sdk/ui/utils/text-direction';
import { forwardRef as createForwardRef, useContext, useMemo } from 'react';
import type { ComponentPropsWithoutRef, MouseEvent, Ref } from 'react';

import { composeRefs } from '~/components/shared/libs/compose-refs';
import { useLegalLinksConfig } from '~/components/shared/primitives/legal-links/inline-legal-links';
import {
	useFirstPaintPrivacyChoicesLink,
	useSessionSurface,
} from '~/context/session-surface-context';
import type { SessionSurface } from '~/context/session-surface-context';
import { DeferredSessionContext } from '~/deferred/deferred-session-context';
import { ControlLabel, withoutName } from '~/session/parts';

/**
 * Footer link for a policy's Notice at Collection (such as California's
 * CCPA notice). Mounts the `noticeAtCollection` carrier so seeing the link
 * delivers the notice without a blocking banner.
 */
export type NoticeAtCollectionLinkProps = Omit<
	ComponentPropsWithoutRef<'a'>,
	'children'
>;

const FallbackText = ({
	label,
	lang,
}: {
	readonly label: string;
	readonly lang?: string;
}) =>
	lang ? (
		<span
			lang={lang}
			dir={getTextDirection(lang)}
		>
			{label}
		</span>
	) : (
		label
	);

const useFallbackLink = () => {
	const deferredSession = useContext(DeferredSessionContext);
	const firstPaintLink = useFirstPaintPrivacyChoicesLink();
	return deferredSession?.attached
		? undefined
		: (deferredSession?.privacyChoicesLink ?? firstPaintLink);
};

const LiveNoticeAtCollectionLink = createForwardRef<
	HTMLAnchorElement,
	NoticeAtCollectionLinkProps & { readonly surface: SessionSurface }
>(({ href, onClick, surface, ...props }, ref) => {
	const nac = surface.persistent.noticeAtCollection;
	const legalLinks = useLegalLinksConfig();
	const { bindRef, carrierRef } = surface;
	const mergedRef = useMemo(
		() =>
			nac
				? composeRefs(
						ref as Ref<Element>,
						bindRef(nac.id),
						carrierRef('noticeAtCollection')
					)
				: (ref as Ref<Element>),
		[bindRef, carrierRef, nac, ref]
	);
	if (!nac) {
		return null;
	}
	const label = surface.text.persistentLinkLabelOf(nac);
	const safeProps = withoutName(surface, nac, props);
	const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
		onClick?.(event);
		if (event.defaultPrevented) {
			return;
		}
		void surface.persistent.actions.press(nac.id);
	};
	const resolvedHref = resolveSafeNoticeHref(
		href,
		surface.noticeHref,
		legalLinks?.privacyPolicy?.href
	);
	return (
		<a
			{...safeProps}
			ref={mergedRef as Ref<HTMLAnchorElement>}
			data-inth-carrier="noticeAtCollection"
			data-inth-control={nac.id}
			data-testid={`consent-control-${nac.id}`}
			href={resolvedHref}
			onClick={handleClick}
		>
			<ControlLabel
				surface={surface}
				control={nac}
				label={label}
			/>
		</a>
	);
});

LiveNoticeAtCollectionLink.displayName = 'LiveNoticeAtCollectionLink';

const FallbackNoticeAtCollectionLink = createForwardRef<
	HTMLAnchorElement,
	NoticeAtCollectionLinkProps & {
		readonly fallback: FirstPaintNoticeAtCollection;
	}
>(({ fallback, href, ...props }, ref) => {
	const legalLinks = useLegalLinksConfig();
	const resolvedHref = resolveSafeNoticeHref(
		href,
		fallback.href,
		legalLinks?.privacyPolicy?.href
	);
	return (
		<a
			{...props}
			ref={ref}
			data-inth-carrier="noticeAtCollection"
			data-inth-control={fallback.control}
			data-testid={`consent-control-${fallback.control}`}
			href={resolvedHref}
		>
			<FallbackText
				label={fallback.label}
				lang={fallback.lang}
			/>
		</a>
	);
});

FallbackNoticeAtCollectionLink.displayName = 'FallbackNoticeAtCollectionLink';

export const NoticeAtCollectionLink = createForwardRef<
	HTMLAnchorElement,
	NoticeAtCollectionLinkProps
>((props, ref) => {
	const surface = useSessionSurface();
	const fallback = useFallbackLink()?.noticeAtCollection;
	if (surface?.envelope) {
		return (
			<LiveNoticeAtCollectionLink
				{...props}
				ref={ref}
				surface={surface}
			/>
		);
	}
	if (!fallback) {
		return null;
	}
	return (
		<FallbackNoticeAtCollectionLink
			{...props}
			ref={ref}
			fallback={fallback}
		/>
	);
});

NoticeAtCollectionLink.displayName = 'NoticeAtCollectionLink';

const LiveSignalStatus = ({
	surface,
}: {
	readonly surface: SessionSurface;
}) => {
	const signal = surface.persistent.signalStatus;
	const { bindRef } = surface;
	const ref = useMemo(
		() => (signal ? bindRef(signal.id) : undefined),
		[bindRef, signal]
	);
	if (!signal) {
		return null;
	}
	return (
		<output
			ref={ref}
			data-inth-control={signal.id}
			data-testid="consent-control-signal-status"
		>
			<ControlLabel
				surface={surface}
				control={signal}
			/>
		</output>
	);
};

/**
 * The signal-status line (such as California's "Opt-Out Request Honored"
 * under Global Privacy Control), bound to its envelope control.
 *
 * @internal
 */
export const SignalStatus = ({
	fallback,
	surface,
}: {
	readonly fallback?: FirstPaintSignalStatus;
	readonly surface: SessionSurface | null;
}) => {
	if (surface?.envelope) {
		return <LiveSignalStatus surface={surface} />;
	}
	if (!fallback) {
		return null;
	}
	return (
		<output
			data-inth-control={fallback.control}
			data-testid="consent-control-signal-status"
		>
			<FallbackText
				label={fallback.label}
				lang={fallback.lang}
			/>
		</output>
	);
};
