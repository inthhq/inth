import surfaceStyles from '@inth/sdk/ui/styles/components/consent-surface';
import {
	BANNER_OPEN_ATTRIBUTE,
	SESSION_CLASSES,
	SESSION_CSS,
} from '@inth/sdk/ui/utils/envelope-styles';
import type {
	CarrierId,
	SurfaceControl,
} from '@inth/sdk/ui/utils/envelope-surface';
import { For, Show } from 'solid-js';
import type { Component } from 'solid-js';

import { useSessionSurface } from '../hooks';
import { useTheme } from '../hooks/use-theme';
import type { SessionSurface } from '../runtime/session-surface';
import { useUIConfig } from '../use-ui-config';
import { useSessionRefs } from './element-refs';
import { ControlLabel, OptOutIcon } from './parts';

interface SessionLinkProps {
	surface: SessionSurface;
	control: SurfaceControl;
	carrier?: CarrierId;
	href?: string | undefined;
	onClick: () => void;
	noStyle: boolean;
}

/** One link of the region, bound and, for a notice carrier, delivering. */
const SessionLink: Component<SessionLinkProps> = (props) => {
	const refs = useSessionRefs();
	const content = () => (
		<>
			<ControlLabel
				surface={props.surface}
				control={props.control}
				label={props.surface.text.persistentLinkLabelOf(props.control)}
			/>
			<OptOutIcon control={props.control} />
		</>
	);
	// One ref for both tags: only one renders at a time.
	const bound = refs.carrier(
		() => props.carrier,
		() => props.control.id
	);

	return (
		<Show
			when={props.href !== undefined}
			fallback={
				<button
					class={props.noStyle ? undefined : surfaceStyles.rightLink}
					data-inth-carrier={props.carrier}
					data-inth-control={props.control.id}
					data-testid={`consent-control-${props.control.id}`}
					ref={bound}
					type="button"
					onClick={() => props.onClick()}
				>
					{content()}
				</button>
			}
		>
			<a
				class={props.noStyle ? undefined : surfaceStyles.rightLink}
				data-inth-carrier={props.carrier}
				data-inth-control={props.control.id}
				data-testid={`consent-control-${props.control.id}`}
				ref={bound}
				href={props.href}
				onClick={() => props.onClick()}
			>
				{content()}
			</a>
		</Show>
	);
};

const SignalStatus: Component<{
	surface: SessionSurface;
	control: SurfaceControl;
}> = (props) => {
	const refs = useSessionRefs();
	const bindControl = refs.bind(() => props.control.id);

	return (
		<output
			ref={bindControl}
			data-inth-control={props.control.id}
			data-testid="consent-control-signal-status"
		>
			<ControlLabel
				surface={props.surface}
				control={props.control}
			/>
		</output>
	);
};

/**
 * The links the envelope requires on every page: the settings link
 * carrying an objectable notice, rights placed as persistent links with
 * their status, the notice at collection and the signal line, with the
 * session stylesheet. `InthProvider` renders it in a region of its own, so
 * no banner, dialog or trigger setting can remove it. It renders nothing
 * while the policy requires none of them.
 *
 * It needs an `InthProvider` above it.
 */
export const ConsentRequiredLinks: Component = () => {
	const surface = useSessionSurface();
	const theme = useTheme();
	const config = useUIConfig();
	const noStyle = () => theme().noStyle === true;
	const required = () => {
		const current = surface();
		if (!current) {
			return null;
		}
		const { persistent } = current;
		return persistent.settings ||
			persistent.noticeAtCollection ||
			persistent.signalStatus ||
			persistent.rights.length > 0
			? current
			: null;
	};

	return (
		<Show when={required()}>
			{(current) => (
				<>
					<Show when={!noStyle()}>
						<style nonce={config().nonce}>{SESSION_CSS}</style>
					</Show>
					<nav
						aria-label={current().persistent.label}
						{...{
							[BANNER_OPEN_ATTRIBUTE]: current().bannerOpen ? '' : undefined,
						}}
						class={noStyle() ? undefined : SESSION_CLASSES.persistentLinks}
						data-testid="consent-persistent-links"
						dir={current().text.dir}
						lang={current().text.language}
					>
						<Show when={current().persistent.settings}>
							{(settings) => (
								<SessionLink
									surface={current()}
									control={settings()}
									carrier="settingsLink"
									noStyle={noStyle()}
									onClick={() => current().openSettings()}
								/>
							)}
						</Show>
						<For
							each={current().persistent.rights}
							keyed={(right) => right.id}
						>
							{(right) => (
								<span>
									<SessionLink
										surface={current()}
										control={right()}
										noStyle={noStyle()}
										onClick={() =>
											current().persistent.actions.pressRight(
												right().id,
												current().host
											)
										}
									/>
									<Show when={(right().exercised?.length ?? 0) > 0}>
										<output
											data-testid={`consent-control-status-${right().id}`}
										>
											{' '}
											{current().exercisedText}
										</output>
									</Show>
								</span>
							)}
						</For>
						<Show when={current().persistent.noticeAtCollection}>
							{(notice) => (
								<SessionLink
									surface={current()}
									control={notice()}
									carrier="noticeAtCollection"
									href={current().noticeHref}
									noStyle={noStyle()}
									onClick={() => {
										void current().persistent.actions.press(notice().id);
									}}
								/>
							)}
						</Show>
						<Show when={current().persistent.signalStatus}>
							{(signal) => (
								<SignalStatus
									surface={current()}
									control={signal()}
								/>
							)}
						</Show>
					</nav>
				</>
			)}
		</Show>
	);
};
