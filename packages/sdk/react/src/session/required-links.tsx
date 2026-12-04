'use client';

import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import * as linksSheet from '@inth/sdk/ui/styles/sheets/links';
import * as tokensSheet from '@inth/sdk/ui/styles/sheets/tokens';
import {
	BANNER_OPEN_ATTRIBUTE,
	SESSION_CLASSES,
} from '@inth/sdk/ui/utils/envelope-styles';
import type {
	CarrierId,
	SurfaceControl,
} from '@inth/sdk/ui/utils/envelope-surface';
import { useMemo } from 'react';

import { composeRefs } from '~/components/shared/libs/compose-refs';
import {
	SurfaceStyles,
	useSurfaceSheetsReady,
} from '~/components/shared/surface-styles';
import type { SurfaceStyleSheet } from '~/components/shared/surface-styles';
import type { SessionSurface } from '~/context/session-surface-context';
import { useTheme } from '~/hooks/use-theme';

import { ControlLabel, OptOutIcon } from './parts';

const REQUIRED_LINKS_SHEETS = [tokensSheet, linksSheet] as const;

/** One link of the region, with refs of its own (§4.6 binding and delivery). */
const SessionLink = ({
	surface,
	control,
	carrier,
	href,
	onClick,
	noStyle,
}: {
	surface: SessionSurface;
	control: SurfaceControl;
	carrier?: CarrierId;
	href?: string;
	onClick: () => void;
	noStyle: boolean;
}) => {
	const { bindRef, carrierRef } = surface;
	const ref = useMemo(
		() =>
			carrier
				? composeRefs(bindRef(control.id), carrierRef(carrier))
				: bindRef(control.id),
		[bindRef, carrierRef, control.id, carrier]
	);
	const shared = {
		className: noStyle ? undefined : surfaceStyles.rightLink,
		'data-inth-carrier': carrier,
		'data-inth-control': control.id,
		'data-testid': `consent-control-${control.id}`,
	};
	const content = (
		<>
			<ControlLabel
				surface={surface}
				control={control}
				label={surface.text.persistentLinkLabelOf(control)}
			/>
			<OptOutIcon
				always
				control={control}
			/>
		</>
	);
	return href === undefined ? (
		<button
			{...shared}
			ref={ref}
			type="button"
			onClick={onClick}
		>
			{content}
		</button>
	) : (
		<a
			{...shared}
			ref={ref}
			href={href}
			onClick={onClick}
		>
			{content}
		</a>
	);
};

const SignalStatus = ({
	surface,
	control,
}: {
	surface: SessionSurface;
	control: SurfaceControl;
}) => {
	const { bindRef } = surface;
	const ref = useMemo(() => bindRef(control.id), [bindRef, control.id]);
	return (
		<output
			ref={ref}
			data-inth-control={control.id}
			data-testid="consent-control-signal-status"
		>
			<ControlLabel
				surface={surface}
				control={control}
			/>
		</output>
	);
};

const RequiredLinksRegion = ({
	noStyle,
	sheets,
	surface,
}: {
	noStyle: boolean;
	sheets: readonly SurfaceStyleSheet[];
	surface: SessionSurface;
}) => {
	const sheetsReady = useSurfaceSheetsReady(sheets, noStyle);
	if (!sheetsReady) {
		return null;
	}
	const { persistent, text } = surface;
	const {
		settings,
		noticeAtCollection: nac,
		signalStatus: signal,
	} = persistent;
	return (
		<>
			<SurfaceStyles
				sheets={sheets}
				noStyle={noStyle}
			/>
			<nav
				aria-label={persistent.label}
				{...{
					[BANNER_OPEN_ATTRIBUTE]: surface.bannerOpen ? '' : undefined,
				}}
				className={noStyle ? undefined : SESSION_CLASSES.persistentLinks}
				data-testid="consent-persistent-links"
				dir={text.dir}
				lang={text.language}
				suppressHydrationWarning
			>
				{settings ? (
					<SessionLink
						surface={surface}
						control={settings}
						carrier="settingsLink"
						noStyle={noStyle}
						onClick={() => surface.openSettings()}
					/>
				) : null}
				{persistent.rights.map((right) => (
					<span key={right.id}>
						<SessionLink
							surface={surface}
							control={right}
							noStyle={noStyle}
							onClick={() =>
								surface.persistent.actions.pressRight(right.id, surface.host)
							}
						/>
						{(right.exercised?.length ?? 0) > 0 ? (
							<output data-testid={`consent-control-status-${right.id}`}>
								{' '}
								{surface.exercisedText}
							</output>
						) : null}
					</span>
				))}
				{nac ? (
					<SessionLink
						surface={surface}
						control={nac}
						carrier="noticeAtCollection"
						href={surface.noticeHref}
						noStyle={noStyle}
						onClick={() => {
							void surface.persistent.actions.press(nac.id);
						}}
					/>
				) : null}
				{signal ? (
					<SignalStatus
						surface={surface}
						control={signal}
					/>
				) : null}
			</nav>
		</>
	);
};

/**
 * The links the envelope requires on every page (§4.2): the settings link
 * carrying an objectable notice, rights placed as persistent links with
 * their status, the notice at collection and the signal line.
 * `ConsentSessionProvider` renders it, so no banner, dialog or trigger
 * setting can remove it.
 */
export const ConsentRequiredLinks = ({
	sheets = REQUIRED_LINKS_SHEETS,
	surface,
}: {
	sheets?: readonly SurfaceStyleSheet[];
	surface: SessionSurface;
}) => {
	const noStyle = useTheme().noStyle === true;
	const { persistent } = surface;
	const {
		settings,
		noticeAtCollection: nac,
		signalStatus: signal,
	} = persistent;
	if (!(settings || nac || signal || persistent.rights.length > 0)) {
		return null;
	}
	return (
		<RequiredLinksRegion
			noStyle={noStyle}
			sheets={sheets}
			surface={surface}
		/>
	);
};
